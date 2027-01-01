#import <AppKit/AppKit.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <LocalAuthenticationEmbeddedUI/LocalAuthenticationEmbeddedUI.h>
#import <QuartzCore/QuartzCore.h>

// The embedded system control must be attached to a visible window before
// evaluation. Keep the window key and intercept input to the WebView below.
API_AVAILABLE(macos(12.0))
@interface DMTouchIDPrompt : NSView
@property(nonatomic, strong) LAContext *context;
@property(nonatomic, strong) NSVisualEffectView *card;
@property(nonatomic, weak) NSResponder *previous;
@property(nonatomic, copy) void (^completion)(BOOL);
@property(nonatomic) BOOL pressedOutside;
@end

@implementation DMTouchIDPrompt
- (instancetype)initWithContext:(LAContext *)context caption:(NSString *)caption
                     completion:(void (^)(BOOL))completion {
    self = [super initWithFrame:NSZeroRect];
    if (!self) return nil;
    _context = context;
    _completion = [completion copy];
    self.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    self.wantsLayer = YES;
    self.layer.backgroundColor = [NSColor colorWithWhite:0 alpha:0.12].CGColor;

    _card = [NSVisualEffectView new];
    _card.material = NSVisualEffectMaterialPopover;
    _card.blendingMode = NSVisualEffectBlendingModeWithinWindow;
    _card.wantsLayer = YES;
    _card.layer.cornerRadius = 18;
    _card.layer.masksToBounds = YES;
    _card.layer.borderWidth = 1;
    _card.layer.borderColor = NSColor.separatorColor.CGColor;
    [self addSubview:_card];

    LAAuthenticationView *icon = [[LAAuthenticationView alloc] initWithContext:context
                                                                  controlSize:NSControlSizeLarge];
    NSTextField *label = [NSTextField labelWithString:caption];
    label.alignment = NSTextAlignmentCenter;
    label.font = [NSFont systemFontOfSize:15 weight:NSFontWeightMedium];
    [_card addSubview:icon];
    [_card addSubview:label];
    for (NSView *view in @[_card, icon, label]) view.translatesAutoresizingMaskIntoConstraints = NO;
    [NSLayoutConstraint activateConstraints:@[
        [_card.centerXAnchor constraintEqualToAnchor:self.centerXAnchor],
        [_card.centerYAnchor constraintEqualToAnchor:self.centerYAnchor],
        [_card.widthAnchor constraintGreaterThanOrEqualToConstant:248],
        [icon.centerXAnchor constraintEqualToAnchor:_card.centerXAnchor],
        [icon.topAnchor constraintEqualToAnchor:_card.topAnchor constant:24],
        [label.centerXAnchor constraintEqualToAnchor:_card.centerXAnchor],
        [label.leadingAnchor constraintEqualToAnchor:_card.leadingAnchor constant:24],
        [label.topAnchor constraintEqualToAnchor:icon.bottomAnchor constant:14],
        [_card.bottomAnchor constraintEqualToAnchor:label.bottomAnchor constant:24],
    ]];
    return self;
}

- (void)attachToWindow:(NSWindow *)window {
    NSView *parent = window.contentView;
    self.frame = parent.bounds;
    self.previous = window.firstResponder;
    [parent addSubview:self positioned:NSWindowAbove relativeTo:nil];
    [parent layoutSubtreeIfNeeded];
    [window makeFirstResponder:self];
    for (NSString *name in @[NSWindowDidResignKeyNotification, NSWindowWillCloseNotification]) {
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(cancelOperation:)
                                                   name:name object:window];
    }
    NSAccessibilityPostNotification(self.card, NSAccessibilityCreatedNotification);
}

- (void)finish:(BOOL)approved {
    // All exits, including late replies after cancellation, run on the main queue.
    void (^done)(BOOL) = self.completion;
    if (!done) return;
    self.completion = nil;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    if (!approved) [self.context invalidate];
    NSWindow *window = self.window;
    NSResponder *previous = self.previous;
    [self removeFromSuperview];
    [window makeFirstResponder:previous];
    done(approved);
}

- (BOOL)acceptsFirstResponder { return YES; }
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (NSView *)hitTest:(NSPoint)point { return [super hitTest:point] ? self : nil; }
- (void)cancelOperation:(id)sender { [self finish:NO]; }
- (BOOL)accessibilityPerformCancel { [self finish:NO]; return YES; }
- (void)keyDown:(NSEvent *)event {
    if (event.keyCode == 53) [self cancelOperation:self];
}
- (BOOL)outside:(NSEvent *)event {
    return !NSPointInRect([self convertPoint:event.locationInWindow fromView:nil], self.card.frame);
}
- (void)mouseDown:(NSEvent *)event { self.pressedOutside = [self outside:event]; }
- (void)mouseUp:(NSEvent *)event {
    if (self.pressedOutside && [self outside:event]) [self cancelOperation:self];
    self.pressedOutside = NO;
}
@end

// Called synchronously by the Tauri worker, never block the AppKit thread.
API_AVAILABLE(macos(12.0))
BOOL dm_prompt(LAContext *context, NSString *caption) {
    if (NSThread.isMainThread) return NO;
    dispatch_semaphore_t completed = dispatch_semaphore_create(0);
    __block BOOL approved = NO;
    dispatch_async(dispatch_get_main_queue(), ^{
        NSWindow *window = NSApp.keyWindow;
        if (!window.contentView || !window.isVisible || !NSApp.isActive) {
            dispatch_semaphore_signal(completed);
            return;
        }
        DMTouchIDPrompt *prompt = [[DMTouchIDPrompt alloc] initWithContext:context caption:caption
            completion:^(BOOL success) {
                approved = success;
                dispatch_semaphore_signal(completed);
            }];
        [prompt attachToWindow:window];
        __weak DMTouchIDPrompt *weakPrompt = prompt;
        [context evaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics
                localizedReason:context.localizedReason reply:^(BOOL success, NSError *error) {
            dispatch_async(dispatch_get_main_queue(), ^{ [weakPrompt finish:success]; });
        }];
    });
    dispatch_semaphore_wait(completed, DISPATCH_TIME_FOREVER);
    return approved;
}
