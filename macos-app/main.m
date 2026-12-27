#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#include <arpa/inet.h>
#include <netinet/in.h>
#include <signal.h>
#include <sys/socket.h>
#include <unistd.h>

static NSInteger const kDefaultServerPort = 4325;
static NSString *const kPingPath = @"/api/ping";
static NSString *const kVaultPrefKey = @"WasdeloVaultPath";

static NSColor *NightBgColor(void) {
    return [NSColor colorWithSRGBRed:3.0 / 255.0
                               green:5.0 / 255.0
                                blue:11.0 / 255.0
                               alpha:1.0];
}

static BOOL IsLocalServerURL(NSURL * _Nullable url) {
    if (!url) return NO;
    NSString *scheme = url.scheme.lowercaseString ?: @"";
    NSString *host = url.host.lowercaseString ?: @"";
    return ([scheme isEqualToString:@"http"] || [scheme isEqualToString:@"https"]) &&
           ([host isEqualToString:@"127.0.0.1"] || [host isEqualToString:@"localhost"]);
}

@interface AppDelegate : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler>
@property (nonatomic, strong) NSWindow *mainWindow;
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, strong) NSTask * _Nullable serverTask;
@property (nonatomic, assign) BOOL ownedSidecar;
@property (nonatomic, copy) NSString *activeServerOrigin;
@end

@implementation AppDelegate

- (NSString *)defaultVaultPath {
    return [NSHomeDirectory() stringByAppendingPathComponent:@"Desktop/Second Brain"];
}

- (NSString *)activeVaultPath {
    NSString *envOverride = NSProcessInfo.processInfo.environment[@"WASDELO_VAULT_PATH"];
    if (envOverride.length > 0) {
        return envOverride.stringByExpandingTildeInPath;
    }
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:kVaultPrefKey];
    if (saved.length > 0) {
        return saved.stringByExpandingTildeInPath;
    }
    return [self defaultVaultPath];
}

- (NSString *)bundledAppRoot {
    NSString *resApp = [[[NSBundle mainBundle] resourcePath] stringByAppendingPathComponent:@"app"];
    NSString *serverFile = [resApp stringByAppendingPathComponent:@"server/app.py"];
    if ([[NSFileManager defaultManager] fileExistsAtPath:serverFile]) {
        return resApp;
    }
    return NSHomeDirectory();
}

- (NSString * _Nullable)findPythonExecutable {
    NSString *home = NSHomeDirectory();
    NSArray<NSString *> *candidates = @[
        [home stringByAppendingPathComponent:@".local/bin/python3"],
        @"/opt/homebrew/bin/python3",
        @"/usr/local/bin/python3",
        @"/usr/bin/python3",
    ];
    NSFileManager *fm = [NSFileManager defaultManager];
    for (NSString *cand in candidates) {
        if ([fm isExecutableFileAtPath:cand]) {
            return cand;
        }
    }
    return nil;
}

- (BOOL)isPortInUse:(NSInteger)port {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return NO;
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons((uint16_t)port);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int res = connect(fd, (struct sockaddr *)&addr, sizeof(addr));
    close(fd);
    return res == 0;
}

- (NSInteger)pickFreePortStartingAt:(NSInteger)startPort {
    if (![self isPortInUse:startPort]) {
        return startPort;
    }
    for (NSInteger p = 4327; p <= 4345; p++) {
        if (![self isPortInUse:p]) {
            return p;
        }
    }
    return startPort;
}

- (BOOL)pingServerOnceOnOrigin:(NSString *)origin
                       timeout:(NSTimeInterval)timeoutSeconds
                  outVaultPath:(NSString * _Nullable * _Nullable)outVaultPath
                     outWebDir:(NSString * _Nullable * _Nullable)outWebDir {
    NSURL *pingURL = [NSURL URLWithString:[origin stringByAppendingString:kPingPath]];
    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration ephemeralSessionConfiguration];
    cfg.timeoutIntervalForRequest = timeoutSeconds;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:cfg];

    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    __block BOOL ok = NO;
    __block NSString *reportedVault = nil;
    __block NSString *reportedWebDir = nil;
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:pingURL];
    req.cachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
    [[session dataTaskWithRequest:req
                completionHandler:^(NSData *data, NSURLResponse *resp, NSError *err) {
        NSHTTPURLResponse *httpResp = [resp isKindOfClass:[NSHTTPURLResponse class]] ? (NSHTTPURLResponse *)resp : nil;
        if (!err && httpResp.statusCode == 200 && data.length > 0) {
            NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            if ([json isKindOfClass:[NSDictionary class]] &&
                [json[@"ok"] boolValue] &&
                [json[@"app"] isEqualToString:@"primordial-planet"]) {
                ok = YES;
                if ([json[@"vault_path"] isKindOfClass:[NSString class]]) {
                    reportedVault = json[@"vault_path"];
                }
                if ([json[@"web_dir"] isKindOfClass:[NSString class]]) {
                    reportedWebDir = json[@"web_dir"];
                }
            }
        }
        dispatch_semaphore_signal(sem);
    }] resume];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)((timeoutSeconds + 0.3) * NSEC_PER_SEC)));
    [session invalidateAndCancel];
    if (outVaultPath) *outVaultPath = reportedVault;
    if (outWebDir) *outWebDir = reportedWebDir;
    return ok;
}

- (BOOL)waitUntilServerReadyOnOrigin:(NSString *)origin
                             timeout:(NSTimeInterval)timeoutSeconds
                             forTask:(NSTask * _Nullable)task {
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:timeoutSeconds];
    while ([[NSDate date] compare:deadline] == NSOrderedAscending) {
        if ([self pingServerOnceOnOrigin:origin timeout:0.4 outVaultPath:nil outWebDir:nil]) {
            return YES;
        }
        if (task && !task.isRunning) {
            return NO;
        }
        [NSThread sleepForTimeInterval:0.15];
    }
    return NO;
}

- (void)showSplashHTML {
    NSString *logoTag = @"<div class=\"orb\"></div>";
    NSString *logoPath = [[self bundledAppRoot] stringByAppendingPathComponent:@"web/assets/logo.png"];
    NSData *logoData = [NSData dataWithContentsOfFile:logoPath];
    if (logoData.length > 0) {
        NSString *b64 = [logoData base64EncodedStringWithOptions:0];
        logoTag = [NSString stringWithFormat:
            @"<img class=\"logo\" src=\"data:image/png;base64,%@\" width=\"76\" height=\"76\" alt=\"w planet\" />",
            b64];
    }

    NSString *html = [NSString stringWithFormat:
        @"<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\">"
        "<style>"
        "html,body{margin:0;padding:0;height:100%%;width:100%%;"
        "background:radial-gradient(circle at 50%% 42%%,#0b152a 0%%,#03050b 72%%);color:#eef2ff;"
        "font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;"
        "display:flex;align-items:center;justify-content:center;}"
        ".wrap{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:20px 24px;}"
        ".logo{width:76px;height:76px;border-radius:22%%;object-fit:cover;"
        "box-shadow:0 12px 34px rgba(56,189,248,.24),0 0 0 1px rgba(245,200,92,.26);}"
        ".orb{width:76px;height:76px;border-radius:22%%;"
        "background:radial-gradient(circle at 35%% 35%%,#38bdf8,#0b152a);}"
        "h1{font-size:17px;font-weight:600;letter-spacing:.02em;margin:0;}"
        ".row{display:flex;align-items:center;gap:10px;margin-top:2px;}"
        ".track{width:180px;height:4px;border-radius:999px;background:rgba(148,163,184,.2);overflow:hidden;}"
        ".fill{height:100%%;width:8%%;border-radius:999px;background:linear-gradient(90deg,#f5c85c,#38bdf8);transition:width .18s ease-out;}"
        ".pct{min-width:34px;text-align:right;font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;color:#f5c85c;}"
        "p{font-size:11px;color:#94a3b8;margin:0;letter-spacing:.01em;}"
        "</style></head><body><div class=\"wrap\">"
        "%@"
        "<h1>w planet</h1>"
        "<div class=\"row\"><div class=\"track\"><div id=\"b\" class=\"fill\"></div></div>"
        "<span id=\"p\" class=\"pct\">8%%</span></div>"
        "<p>Avvio del motore 3D…</p>"
        "</div><script>"
        "var v=8,b=document.getElementById('b'),p=document.getElementById('p');"
        "setInterval(function(){if(v<18){v+=1;b.style.width=v+'%%';p.textContent=v+'%%';}},160);"
        "</script></body></html>",
        logoTag];
    [self.webView loadHTMLString:html baseURL:nil];
}

- (void)showErrorHTML:(NSString *)detail {
    NSString *escaped = [[detail stringByReplacingOccurrencesOfString:@"&" withString:@"&amp;"]
        stringByReplacingOccurrencesOfString:@"<" withString:@"&lt;"];
    NSString *html = [NSString stringWithFormat:
        @"<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\">"
        "<style>"
        "html,body{margin:0;padding:0;height:100%%;width:100%%;background:#03050b;color:#eef2ff;"
        "font-family:-apple-system,BlinkMacSystemFont,sans-serif;"
        "display:flex;align-items:center;justify-content:center;}"
        ".card{max-width:480px;padding:28px;border-radius:16px;background:#0b1120;"
        "border:1px solid rgba(245,200,92,.28);text-align:center;}"
        "h1{font-size:17px;margin:0 0 10px;}"
        "p{font-size:13px;color:#94a3b8;line-height:1.5;margin:0;}"
        "</style></head><body><div class=\"card\">"
        "<h1>Impossibile avviare il sidecar locale</h1>"
        "<p>%@</p></div></body></html>", escaped];
    [self.webView loadHTMLString:html baseURL:nil];
}

- (void)stopOwnedSidecar {
    if (!self.ownedSidecar || !self.serverTask) return;
    if (self.serverTask.isRunning) {
        pid_t pid = self.serverTask.processIdentifier;
        [self.serverTask terminate];
        NSDate *waitUntil = [NSDate dateWithTimeIntervalSinceNow:0.8];
        while (self.serverTask.isRunning && [[NSDate date] compare:waitUntil] == NSOrderedAscending) {
            [NSThread sleepForTimeInterval:0.05];
        }
        if (self.serverTask.isRunning && pid > 0) {
            kill(pid, SIGKILL);
        }
    }
    self.serverTask = nil;
    self.ownedSidecar = NO;
}

- (void)bootSidecarAndLoad {
    [self showSplashHTML];
    NSString *appRoot = [self bundledAppRoot];
    NSString *expectedWebDir = [[appRoot stringByAppendingPathComponent:@"web"] stringByStandardizingPath];
    NSString *vaultPath = [self activeVaultPath];
    NSString *pythonBin = [self findPythonExecutable];
    if (!self.activeServerOrigin) {
        self.activeServerOrigin = [NSString stringWithFormat:@"http://127.0.0.1:%ld", (long)kDefaultServerPort];
    }

    __weak typeof(self) weakSelf = self;
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        __strong typeof(weakSelf) strongSelf = weakSelf;
        if (!strongSelf) return;

        NSString *defaultOrigin = [NSString stringWithFormat:@"http://127.0.0.1:%ld", (long)kDefaultServerPort];
        NSString *runningVault = nil;
        NSString *runningWebDir = nil;
        BOOL existingReady = [strongSelf pingServerOnceOnOrigin:defaultOrigin
                                                       timeout:0.35
                                                  outVaultPath:&runningVault
                                                     outWebDir:&runningWebDir];
        BOOL canReuseExisting = existingReady &&
            runningWebDir.length > 0 &&
            [runningWebDir.stringByStandardizingPath isEqualToString:expectedWebDir];

        BOOL ready = NO;
        NSString *chosenOrigin = defaultOrigin;
        NSString *errDetail = nil;

        if (canReuseExisting) {
            ready = YES;
            NSString *normRunning = runningVault.stringByStandardizingPath ?: @"";
            NSString *normActive = vaultPath.stringByStandardizingPath ?: @"";
            if (![normRunning isEqualToString:normActive]) {
                [strongSelf pushVaultConfigSync:vaultPath onOrigin:chosenOrigin];
            }
        } else {
            NSInteger chosenPort = [strongSelf pickFreePortStartingAt:kDefaultServerPort];
            chosenOrigin = [NSString stringWithFormat:@"http://127.0.0.1:%ld", (long)chosenPort];
            if (!pythonBin) {
                errDetail = @"Python 3 non trovato sul sistema (cercato in ~/.local/bin, /opt/homebrew/bin, /usr/local/bin, /usr/bin).";
            } else {
                NSTask *task = [[NSTask alloc] init];
                task.executableURL = [NSURL fileURLWithPath:pythonBin];
                task.arguments = @[
                    @"-m", @"server.app",
                    @"--host", @"127.0.0.1",
                    @"--port", [NSString stringWithFormat:@"%ld", (long)chosenPort],
                    @"--vault", vaultPath,
                    @"--web-dir", expectedWebDir
                ];
                task.currentDirectoryURL = [NSURL fileURLWithPath:appRoot isDirectory:YES];
                task.standardOutput = [NSFileHandle fileHandleWithNullDevice];
                NSPipe *errPipe = [NSPipe pipe];
                task.standardError = errPipe;

                // Drain stderr asynchronously with a capped buffer to prevent pipe deadlocks
                NSMutableData *errBuf = [NSMutableData data];
                NSLock *errLock = [[NSLock alloc] init];
                NSFileHandle *errRead = errPipe.fileHandleForReading;
                errRead.readabilityHandler = ^(NSFileHandle *handle) {
                    NSData *chunk = [handle availableData];
                    if (chunk.length == 0) {
                        handle.readabilityHandler = nil;
                        return;
                    }
                    [errLock lock];
                    if (errBuf.length < 16384) {
                        [errBuf appendData:chunk];
                    }
                    [errLock unlock];
                };

                NSError *launchErr = nil;
                if ([task launchAndReturnError:&launchErr]) {
                    strongSelf.serverTask = task;
                    strongSelf.ownedSidecar = YES;
                    ready = [strongSelf waitUntilServerReadyOnOrigin:chosenOrigin timeout:10.0 forTask:task];
                    if (!ready) {
                        [strongSelf stopOwnedSidecar];
                        errRead.readabilityHandler = nil;
                        [errLock lock];
                        NSString *errTxt = [[NSString alloc] initWithData:errBuf encoding:NSUTF8StringEncoding] ?: @"";
                        [errLock unlock];
                        errDetail = errTxt.length > 0 ? errTxt : [NSString stringWithFormat:@"Timeout avvio server locale su %@.", chosenOrigin];
                    }
                } else {
                    errRead.readabilityHandler = nil;
                    errDetail = launchErr.localizedDescription ?: @"Errore avvio sidecar Python.";
                }
            }
        }

        dispatch_async(dispatch_get_main_queue(), ^{
            strongSelf.activeServerOrigin = chosenOrigin;
            if (ready) {
                NSSet *cacheTypes = [NSSet setWithObjects:WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache, nil];
                [[WKWebsiteDataStore defaultDataStore] removeDataOfTypes:cacheTypes
                                                           modifiedSince:[NSDate distantPast]
                                                       completionHandler:^{
                    NSURL *url = [NSURL URLWithString:[chosenOrigin stringByAppendingString:@"/"]];
                    NSURLRequest *req = [NSURLRequest requestWithURL:url
                                                         cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                     timeoutInterval:30.0];
                    [strongSelf.webView loadRequest:req];
                }];
            } else {
                [strongSelf showErrorHTML:(errDetail ?: @"Errore sconosciuto.")];
            }
        });
    });
}

- (void)pushVaultConfigSync:(NSString *)vaultPath onOrigin:(NSString *)origin {
    NSURL *cfgURL = [NSURL URLWithString:[origin stringByAppendingString:@"/api/config/vault"]];
    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration ephemeralSessionConfiguration];
    cfg.timeoutIntervalForRequest = 1.5;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:cfg];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:cfgURL];
    req.HTTPMethod = @"POST";
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    req.HTTPBody = [NSJSONSerialization dataWithJSONObject:@{@"vault_path": vaultPath} options:0 error:nil];

    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    [[session dataTaskWithRequest:req completionHandler:^(NSData *d, NSURLResponse *r, NSError *e) {
        dispatch_semaphore_signal(sem);
    }] resume];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.8 * NSEC_PER_SEC)));
    [session invalidateAndCancel];
}

- (void)pushVaultConfigToSidecar:(NSString *)vaultPath {
    NSString *origin = self.activeServerOrigin ?: [NSString stringWithFormat:@"http://127.0.0.1:%ld", (long)kDefaultServerPort];
    NSURL *cfgURL = [NSURL URLWithString:[origin stringByAppendingString:@"/api/config/vault"]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:cfgURL];
    req.HTTPMethod = @"POST";
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    req.HTTPBody = [NSJSONSerialization dataWithJSONObject:@{@"vault_path": vaultPath} options:0 error:nil];

    __weak typeof(self) weakSelf = self;
    [[[NSURLSession sharedSession] dataTaskWithRequest:req
                                   completionHandler:^(NSData *d, NSURLResponse *r, NSError *e) {
        dispatch_async(dispatch_get_main_queue(), ^{
            [weakSelf.webView reload];
        });
    }] resume];
}

#pragma mark - Actions & Menus

- (void)reloadPlanet:(id)sender {
    [self.webView reload];
}

- (void)chooseVaultFolder:(id)sender {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.canChooseFiles = NO;
    panel.canChooseDirectories = YES;
    panel.allowsMultipleSelection = NO;
    panel.message = @"Seleziona la cartella del tuo vault Obsidian (sola lettura)";
    panel.prompt = @"Collega Vault";
    [panel beginSheetModalForWindow:self.mainWindow completionHandler:^(NSModalResponse result) {
        if (result == NSModalResponseOK && panel.URL) {
            NSString *chosen = panel.URL.path;
            [[NSUserDefaults standardUserDefaults] setObject:chosen forKey:kVaultPrefKey];
            [self pushVaultConfigToSidecar:chosen];
        }
    }];
}

- (void)resetDefaultVaultFolder:(id)sender {
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kVaultPrefKey];
    [self pushVaultConfigToSidecar:[self defaultVaultPath]];
}

- (void)openInBrowser:(id)sender {
    NSString *origin = self.activeServerOrigin ?: [NSString stringWithFormat:@"http://127.0.0.1:%ld", (long)kDefaultServerPort];
    [[NSWorkspace sharedWorkspace] openURL:[NSURL URLWithString:origin]];
}

- (void)setupMenus {
    NSMenu *mainMenu = [[NSMenu alloc] init];
    NSApp.mainMenu = mainMenu;

    NSMenuItem *appItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:appItem];
    NSMenu *appMenu = [[NSMenu alloc] init];
    appItem.submenu = appMenu;

    [appMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Collega Vault Obsidian…"
                                                action:@selector(chooseVaultFolder:)
                                         keyEquivalent:@"o"]];
    [appMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Ripristina cartella predefinita"
                                                action:@selector(resetDefaultVaultFolder:)
                                         keyEquivalent:@""]];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Ricarica Pianeta"
                                                action:@selector(reloadPlanet:)
                                         keyEquivalent:@"r"]];
    [appMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Apri nel Browser"
                                                action:@selector(openInBrowser:)
                                         keyEquivalent:@""]];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Nascondi w planet"
                                                action:@selector(hide:)
                                         keyEquivalent:@"h"]];
    [appMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Esci da w planet"
                                                action:@selector(terminate:)
                                         keyEquivalent:@"q"]];

    NSMenuItem *winItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:winItem];
    NSMenu *winMenu = [[NSMenu alloc] initWithTitle:@"Finestra"];
    winItem.submenu = winMenu;
    [winMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Contrai" action:@selector(performMiniaturize:) keyEquivalent:@"m"]];
    [winMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Ridimensiona" action:@selector(performZoom:) keyEquivalent:@""]];
    [winMenu addItem:[[NSMenuItem alloc] initWithTitle:@"Chiudi" action:@selector(performClose:) keyEquivalent:@"w"]];
    NSApp.windowsMenu = winMenu;
}

#pragma mark - App Lifecycle & WKNavigationDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self setupMenus];

    NSRect rect = NSMakeRect(0.0, 0.0, 1400.0, 900.0);
    NSWindow *win = [[NSWindow alloc]
        initWithContentRect:rect
                  styleMask:(NSWindowStyleMaskTitled |
                             NSWindowStyleMaskClosable |
                             NSWindowStyleMaskMiniaturizable |
                             NSWindowStyleMaskResizable)
                    backing:NSBackingStoreBuffered
                      defer:NO];
    win.title = @"w planet";
    win.minSize = NSMakeSize(960.0, 640.0);
    win.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    win.titlebarAppearsTransparent = YES;
    win.backgroundColor = NightBgColor();
    [win center];
    [win setFrameAutosaveName:@"PrimordialPlanetMainWindow"];

    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    [cfg.userContentController addScriptMessageHandler:self name:@"wPlanetChooseVault"];
    WKWebView *wv = [[WKWebView alloc] initWithFrame:rect configuration:cfg];
    [wv setValue:@NO forKey:@"drawsBackground"];
    wv.navigationDelegate = self;
    wv.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    win.contentView = wv;

    self.mainWindow = win;
    self.webView = wv;
    [win makeKeyAndOrderFront:nil];
    [NSApp activate];

    [self bootSidecarAndLoad];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender {
    return YES;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    [self stopOwnedSidecar];
}

- (void)userContentController:(WKUserContentController *)userContentController
      didReceiveScriptMessage:(WKScriptMessage *)message {
    if ([message.name isEqualToString:@"wPlanetChooseVault"]) {
        [self chooseVaultFolder:nil];
    }
}

- (void)webView:(WKWebView *)webView
    decidePolicyForNavigationAction:(WKNavigationAction *)navigationAction
                    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = navigationAction.request.URL;
    if (!url) {
        decisionHandler(WKNavigationActionPolicyAllow);
        return;
    }
    NSString *scheme = url.scheme.lowercaseString ?: @"";
    if (IsLocalServerURL(url) ||
        [scheme isEqualToString:@"about"] ||
        [scheme isEqualToString:@"data"] ||
        [scheme isEqualToString:@"blob"]) {
        decisionHandler(WKNavigationActionPolicyAllow);
        return;
    }
    // Forward obsidian:// and external URLs to macOS Workspace
    [[NSWorkspace sharedWorkspace] openURL:url];
    decisionHandler(WKNavigationActionPolicyCancel);
}

@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        AppDelegate *delegate = [[AppDelegate alloc] init];
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
