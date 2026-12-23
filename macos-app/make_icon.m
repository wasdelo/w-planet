#import <Cocoa/Cocoa.h>

static NSData * _Nullable RenderIconPNG(NSInteger pixelSize, NSImage * _Nullable sourceArt) {
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc]
        initWithBitmapDataPlanes:NULL
                      pixelsWide:pixelSize
                      pixelsHigh:pixelSize
                   bitsPerSample:8
                 samplesPerPixel:4
                        hasAlpha:YES
                        isPlanar:NO
                  colorSpaceName:NSDeviceRGBColorSpace
                     bytesPerRow:0
                    bitsPerPixel:0];
    if (!rep) return nil;
    rep.size = NSMakeSize((CGFloat)pixelSize, (CGFloat)pixelSize);

    NSGraphicsContext *ctx = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
    if (!ctx) return nil;

    [NSGraphicsContext saveGraphicsState];
    [NSGraphicsContext setCurrentContext:ctx];
    ctx.shouldAntialias = YES;
    ctx.imageInterpolation = NSImageInterpolationHigh;

    CGFloat s = (CGFloat)pixelSize;
    CGFloat sc = s / 1024.0;
    NSRect rect = NSMakeRect(96.0 * sc, 96.0 * sc, 832.0 * sc, 832.0 * sc);
    NSBezierPath *squircle = [NSBezierPath bezierPathWithRoundedRect:rect
                                                            xRadius:186.0 * sc
                                                            yRadius:186.0 * sc];

    [NSGraphicsContext saveGraphicsState];
    [squircle addClip];

    if (sourceArt) {
        [sourceArt drawInRect:rect
                     fromRect:NSZeroRect
                    operation:NSCompositingOperationSourceOver
                     fraction:1.0];
    } else {

    // Deep primordial space background gradient
    NSGradient *bgGrad = [[NSGradient alloc]
        initWithColors:@[
            [NSColor colorWithSRGBRed:0.015 green:0.025 blue:0.065 alpha:1.0],
            [NSColor colorWithSRGBRed:0.045 green:0.075 blue:0.155 alpha:1.0]
        ]];
    [bgGrad drawInBezierPath:squircle angle:135.0];

    // Atmospheric halo around planet
    NSPoint center = NSMakePoint(512.0 * sc, 512.0 * sc);
    CGFloat planetR = 265.0 * sc;
    NSGradient *halo = [[NSGradient alloc]
        initWithStartingColor:[NSColor colorWithSRGBRed:0.22 green:0.74 blue:0.97 alpha:0.42]
                  endingColor:[NSColor colorWithSRGBRed:0.02 green:0.04 blue:0.10 alpha:0.0]];
    [halo drawFromCenter:center radius:planetR * 0.85 toCenter:center radius:planetR * 1.48 options:0];

    // Planet sphere body
    NSRect planetRect = NSMakeRect(center.x - planetR, center.y - planetR, planetR * 2.0, planetR * 2.0);
    NSBezierPath *planetPath = [NSBezierPath bezierPathWithOvalInRect:planetRect];
    NSGradient *planetGrad = [[NSGradient alloc]
        initWithColors:@[
            [NSColor colorWithSRGBRed:0.04 green:0.10 blue:0.22 alpha:1.0],
            [NSColor colorWithSRGBRed:0.02 green:0.04 blue:0.09 alpha:1.0]
        ]];
    [planetGrad drawInBezierPath:planetPath angle:45.0];

    // Subtle planet rim highlight
    [[NSColor colorWithSRGBRed:0.35 green:0.78 blue:0.98 alpha:0.62] setStroke];
    planetPath.lineWidth = MAX(1.2, 4.0 * sc);
    [planetPath stroke];

    // Elden Beast stylized dinosaur constellation inside/above planet
    NSPoint pts[] = {
        {370.0 * sc, 455.0 * sc}, // tail
        {445.0 * sc, 495.0 * sc}, // hip
        {515.0 * sc, 530.0 * sc}, // chest core
        {590.0 * sc, 605.0 * sc}, // neck
        {645.0 * sc, 632.0 * sc}, // head
        {515.0 * sc, 530.0 * sc},
        {490.0 * sc, 615.0 * sc}, // dorsal wing/crest 1
        {515.0 * sc, 530.0 * sc},
        {560.0 * sc, 645.0 * sc}, // dorsal wing/crest 2
    };

    NSBezierPath *constell = [NSBezierPath bezierPath];
    [constell moveToPoint:pts[0]];
    for (int i = 1; i < 9; i++) {
        [constell lineToPoint:pts[i]];
    }
    [[NSColor colorWithSRGBRed:0.96 green:0.78 blue:0.36 alpha:0.85] setStroke];
    constell.lineWidth = MAX(1.0, 5.5 * sc);
    constell.lineCapStyle = NSLineCapStyleRound;
    constell.lineJoinStyle = NSLineJoinStyleRound;
    [constell stroke];

    // Glowing star nodes
    CGFloat radii[] = {7.0, 9.0, 18.0, 10.0, 12.0, 0.0, 9.0, 0.0, 10.0};
    for (int i = 0; i < 9; i++) {
        if (radii[i] <= 0.0) continue;
        CGFloat r = MAX(1.2, radii[i] * sc);
        NSRect sr = NSMakeRect(pts[i].x - r, pts[i].y - r, r * 2.0, r * 2.0);
        NSBezierPath *dot = [NSBezierPath bezierPathWithOvalInRect:sr];
        if (i == 2) {
            [[NSColor colorWithSRGBRed:1.0 green:0.95 blue:0.72 alpha:1.0] setFill];
        } else {
            [[NSColor colorWithSRGBRed:0.96 green:0.82 blue:0.46 alpha:0.96] setFill];
        }
        [dot fill];
    }
    }

    [NSGraphicsContext restoreGraphicsState];

    [[NSColor colorWithSRGBRed:1.0 green:1.0 blue:1.0 alpha:0.14] setStroke];
    squircle.lineWidth = MAX(1.0, 2.0 * sc);
    [squircle stroke];

    [NSGraphicsContext restoreGraphicsState];
    return [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc < 2) {
            fprintf(stderr, "Usage: make_icon <output_iconset_dir> [source_png]\n");
            return 2;
        }
        NSString *outDir = [NSString stringWithUTF8String:argv[1]];
        NSImage *sourceArt = nil;
        if (argc >= 3) {
            NSString *srcPath = [NSString stringWithUTF8String:argv[2]];
            if ([[NSFileManager defaultManager] fileExistsAtPath:srcPath]) {
                sourceArt = [[NSImage alloc] initWithContentsOfFile:srcPath];
            }
        }
        NSFileManager *fm = [NSFileManager defaultManager];
        [fm createDirectoryAtPath:outDir withIntermediateDirectories:YES attributes:nil error:nil];

        NSDictionary<NSString *, NSNumber *> *sizes = @{
            @"icon_16x16.png": @16,
            @"icon_16x16@2x.png": @32,
            @"icon_32x32.png": @32,
            @"icon_32x32@2x.png": @64,
            @"icon_128x128.png": @128,
            @"icon_128x128@2x.png": @256,
            @"icon_256x256.png": @256,
            @"icon_256x256@2x.png": @512,
            @"icon_512x512.png": @512,
            @"icon_512x512@2x.png": @1024,
        };
        for (NSString *fname in sizes) {
            NSData *png = RenderIconPNG(sizes[fname].integerValue, sourceArt);
            if (!png) return 1;
            [png writeToFile:[outDir stringByAppendingPathComponent:fname] atomically:YES];
        }
    }
    return 0;
}
