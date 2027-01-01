#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

extern void start_app(void);

static UIWindow *window(void) {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if ([scene isKindOfClass:UIWindowScene.class]) {
            UIWindow *key = ((UIWindowScene *)scene).keyWindow;
            if (key) return key;
        }
    }
    return nil;
}

typedef void (*Completion)(bool);
@interface ExportDelegate : NSObject <UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate>
@property(nonatomic) Completion completion;
@end
static ExportDelegate *active;
@implementation ExportDelegate
- (void)finish:(bool)success {
    if (active != self) return;
    Completion callback = self.completion;
    active = nil;
    callback(success);
}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    [self finish:urls.count > 0];
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller { [self finish:true]; }
- (void)presentationControllerDidDismiss:(UIPresentationController *)controller { [self finish:true]; }
@end

bool dm_protect_directory(const char *path) {
    @autoreleasepool {
        return [NSFileManager.defaultManager setAttributes:@{NSFileProtectionKey: NSFileProtectionComplete}
                                              ofItemAtPath:[NSString stringWithUTF8String:path] error:nil];
    }
}

void dm_present_export(const char *path, bool share, Completion completion) {
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *root = window().rootViewController;
        if (active || !root.view.window || root.presentedViewController ||
            UIApplication.sharedApplication.applicationState != UIApplicationStateActive) {
            completion(false);
            return;
        }
        ExportDelegate *delegate = [ExportDelegate new];
        active = delegate;
        delegate.completion = completion;
        if (share) {
            UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:@[url]
                                                                             applicationActivities:nil];
            sheet.popoverPresentationController.sourceView = root.view;
            CGRect frame = root.view.safeAreaLayoutGuide.layoutFrame;
            sheet.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(frame), CGRectGetMaxY(frame)-1, 1, 1);
            sheet.completionWithItemsHandler = ^(UIActivityType type, BOOL done, NSArray *items, NSError *error) {
                [delegate finish:error == nil];
            };
            [root presentViewController:sheet animated:YES completion:nil];
        } else {
            UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc]
                initForExportingURLs:@[url] asCopy:YES];
            picker.delegate = delegate;
            picker.presentationController.delegate = delegate;
            [root presentViewController:picker animated:YES completion:nil];
        }
    });
}

int main(int argc, char **argv) {
    @autoreleasepool {
        // Never expose note contents in the system's app switcher snapshot.
        NSNotificationCenter *events = NSNotificationCenter.defaultCenter;
        __block UIView *cover;
        [events addObserverForName:UIApplicationWillResignActiveNotification object:nil queue:nil usingBlock:^(NSNotification *event) {
            UIWindow *key = window();
            if (!key || cover) return;
            cover = [[UIView alloc] initWithFrame:key.bounds];
            cover.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
            cover.backgroundColor = UIColor.systemBackgroundColor;
            [key addSubview:cover];
        }];
        [events addObserverForName:UIApplicationDidBecomeActiveNotification object:nil queue:nil usingBlock:^(NSNotification *event) {
            [cover removeFromSuperview];
            cover = nil;
        }];
        #if TARGET_OS_SIMULATOR
        extern void dm_probe(void);
        if (getenv("DEMENTIA_LOCAL_ONLY") && getenv("DEMENTIA_IOS_TEST")) dm_probe();
        #endif
        start_app();
    }
    return 0;
}
