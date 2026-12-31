#import "../src-tauri/src/camera.m"
#import <assert.h>

// No camera access on the runner. Exercise the same selector as the app with
// synthetic transport configurations, including an external system default.
@interface TestCamera : NSObject
@property(nonatomic, copy) NSString *deviceType;
@property(nonatomic) BOOL isConnected, isSuspended, isContinuityCamera;
@end
@implementation TestCamera
@end

static TestCamera *camera(NSString *type) {
    TestCamera *item = [TestCamera new];
    item.deviceType = type;
    item.isConnected = YES;
    return item;
}

int main(void) {
    @autoreleasepool {
        TestCamera *internal = camera(AVCaptureDeviceTypeBuiltInWideAngleCamera);
        TestCamera *usbA = camera(@"AVCaptureDeviceTypeExternal");
        TestCamera *usbB = camera(@"AVCaptureDeviceTypeExternalUnknown");
        TestCamera *phone = camera(@"AVCaptureDeviceTypeContinuityCamera");
        TestCamera *virtual = camera(@"virtual");
        if (@available(macOS 14.0, *)) {
            usbA.deviceType = AVCaptureDeviceTypeExternal;
            phone.deviceType = AVCaptureDeviceTypeContinuityCamera;
        }
        phone.isContinuityCamera = YES;
        for (NSArray *devices in @[
            @[usbA, internal, usbB], @[usbB, internal, usbA],
            @[usbA, usbB, internal], @[usbB, usbA, internal],
            @[internal, usbA, usbB], @[internal, usbB, usbA],
            @[phone, virtual, usbA, internal, usbB], @[internal]
        ]) {
            assert((id)builtInCamera(devices) == internal);
            internal.isSuspended = YES;
            assert(!builtInCamera(devices));
            internal.isSuspended = NO;
            internal.isConnected = NO;
            assert(!builtInCamera(devices));
            internal.isConnected = YES;
        }
        for (NSArray *devices in @[@[], @[usbA, usbB], @[phone], @[virtual, phone, usbB]]) {
            assert(!builtInCamera(devices));
        }

        active = [DMCamera new];
        active.token = 2;
        dm_camera_close(1);
        assert(active.token == 2);
        assert(dm_camera_frame(1, 800, NULL, NULL) < 0);
        active.context = [CIContext contextWithOptions:nil];
        CIImage *sample = [[CIImage imageWithColor:[CIColor colorWithRed:1 green:0 blue:0]]
            imageByCroppingToRect:CGRectMake(0, 0, 1600, 900)];
        for (NSNumber *size in @[@0, @800, @1280]) {
            NSData *data = [active jpeg:sample width:size.intValue];
            CIImage *result = [CIImage imageWithData:data];
            assert(result.extent.size.width == (size.intValue ?: 1600));
            assert(result.extent.size.height == result.extent.size.width * 9 / 16);
        }
        dm_camera_close(2);
        assert(!active);
        puts("Built-in camera selection, two USB cameras, disconnects, stale tokens and JPEG sizes passed.");
    }
}
