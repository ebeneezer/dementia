#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <ImageIO/ImageIO.h>

// The WebView's default camera may be external. Never open it to find out.
// Keep the exact device throughout a session, including permission prompts.
static BOOL usable(AVCaptureDevice *device) {
    if (@available(macOS 13.0, *)) {
        if (device.isContinuityCamera) return NO;
    }
    return [device.deviceType isEqualToString:AVCaptureDeviceTypeBuiltInWideAngleCamera]
        && device.isConnected && !device.isSuspended;
}

static AVCaptureDevice *builtInCamera(NSArray<AVCaptureDevice *> *devices) {
    for (AVCaptureDevice *device in devices) {
        if (usable(device)) return device;
    }
    return nil;
}

@interface DMCamera : NSObject <AVCaptureVideoDataOutputSampleBufferDelegate>
@property(nonatomic, strong) AVCaptureDevice *device;
@property(nonatomic, strong) AVCaptureSession *session;
@property(nonatomic, strong) CIContext *context;
@property(nonatomic, strong) CIImage *latest;
@property(nonatomic) NSTimeInterval lastFrame;
@property(nonatomic) NSTimeInterval lastPoll;
@property(nonatomic) int token;
@end

static double now(void) { return NSProcessInfo.processInfo.systemUptime; }

@implementation DMCamera
- (BOOL)start {
    AVCaptureDeviceInput *input = [AVCaptureDeviceInput deviceInputWithDevice:self.device error:NULL];
    AVCaptureSession *session = [AVCaptureSession new];
    if (!input || ![session canAddInput:input]) return NO;
    [session addInput:input];
    if ([session canSetSessionPreset:AVCaptureSessionPreset1920x1080]) {
        session.sessionPreset = AVCaptureSessionPreset1920x1080;
    }
    AVCaptureVideoDataOutput *output = [AVCaptureVideoDataOutput new];
    output.alwaysDiscardsLateVideoFrames = YES;
    output.videoSettings = @{(__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA)};
    if (![session canAddOutput:output]) return NO;
    [output setSampleBufferDelegate:self queue:dispatch_queue_create("dementia.camera.frames", DISPATCH_QUEUE_SERIAL)];
    [session addOutput:output];
    self.session = session;
    self.context = [CIContext contextWithOptions:nil];
    self.lastFrame = now();
    [session startRunning];
    return session.isRunning;
}

- (void)captureOutput:(AVCaptureOutput *)output didOutputSampleBuffer:(CMSampleBufferRef)sample
       fromConnection:(AVCaptureConnection *)connection {
    CVPixelBufferRef buffer = CMSampleBufferGetImageBuffer(sample);
    if (!buffer) return;
    @synchronized (self) {
        self.latest = [CIImage imageWithCVPixelBuffer:buffer];
        self.lastFrame = now();
    }
}

- (NSData *)jpeg:(CIImage *)image width:(int)width {
    if (width > 0 && image.extent.size.width > width) {
        CGFloat scale = width / image.extent.size.width;
        image = [image imageByApplyingTransform:CGAffineTransformMakeScale(scale, scale)];
    }
    CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
    NSDictionary *options = @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality:
                                width ? @0.80 : @0.95};
    NSData *data = [self.context JPEGRepresentationOfImage:image colorSpace:rgb options:options];
    CGColorSpaceRelease(rgb);
    return data;
}
@end

// Commands run on Tauri workers. Serialize start/stop independently of the
// sample queue so stopRunning can drain that queue without deadlocking.
static DMCamera *active;
static int generation;
static void stopCamera(void) {
    [active.session stopRunning];
    active = nil;
}

static void expireIfIdle(int token) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC),
                   dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        @synchronized (DMCamera.class) {
            if (active.token != token) return;
            if (now() - active.lastPoll >= 5) stopCamera();
            else expireIfIdle(token);
        }
    });
}

int dm_camera_open(void) {
    @autoreleasepool {
        @synchronized (DMCamera.class) {
            stopCamera();
            AVCaptureDeviceDiscoverySession *discovery = [AVCaptureDeviceDiscoverySession
                discoverySessionWithDeviceTypes:@[AVCaptureDeviceTypeBuiltInWideAngleCamera]
                mediaType:AVMediaTypeVideo position:AVCaptureDevicePositionUnspecified];
            AVCaptureDevice *device = builtInCamera(discovery.devices);
            if (!device) return -1;
            AVAuthorizationStatus auth = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
            if (auth == AVAuthorizationStatusDenied || auth == AVAuthorizationStatusRestricted) return -2;
            if (auth == AVAuthorizationStatusNotDetermined) {
                [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) {}];
            }
            active = [DMCamera new];
            active.device = device;
            active.token = generation = generation == INT_MAX ? 1 : generation + 1;
            active.lastPoll = now();
            expireIfIdle(active.token);
            return active.token;
        }
    }
}

// Empty response while waiting for permission or the first frame. A width
// of zero requests a still at the original capture resolution.
int dm_camera_frame(int token, int width, void *out, void (*copy)(void *, const void *, size_t)) {
    @autoreleasepool {
        @synchronized (DMCamera.class) {
            if (!active || active.token != token) return -3;
            active.lastPoll = now();
            AVAuthorizationStatus auth = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
            if (auth == AVAuthorizationStatusNotDetermined) return 0;
            if (auth != AVAuthorizationStatusAuthorized) return -2;
            if (!usable(active.device)) return -1;
            if (!active.session && ![active start]) return -3;
            if (!active.session.isRunning) return -3;
            CIImage *image;
            @synchronized (active) {
                if (now() - active.lastFrame > 4) return -3;
                image = active.latest;
            }
            if (!image) return 0;
            NSData *jpeg = [active jpeg:image width:width];
            if (!jpeg.length) return -3;
            copy(out, jpeg.bytes, jpeg.length);
            return 0;
        }
    }
}

void dm_camera_close(int token) {
    @autoreleasepool {
        @synchronized (DMCamera.class) {
            if (active.token == token) stopCamera();
        }
    }
}
