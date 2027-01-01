// Exercise the real AppKit hierarchy without requesting access to a CI keychain.
#import "../src-tauri/src/TouchIDPrompt.m"
#import <assert.h>

// Measure the native control in the same window and at the same backing scale.
API_AVAILABLE(macos(12.0))
static NSSize systemIconSize(NSView *parent, NSControlSize size) {
    LAAuthenticationView *reference = [[LAAuthenticationView alloc] initWithContext:[LAContext new]
                                                                       controlSize:size];
    reference.translatesAutoresizingMaskIntoConstraints = NO;
    [parent addSubview:reference];
    [NSLayoutConstraint activateConstraints:@[
        [reference.centerXAnchor constraintEqualToAnchor:parent.centerXAnchor],
        [reference.centerYAnchor constraintEqualToAnchor:parent.centerYAnchor],
    ]];
    [parent layoutSubtreeIfNeeded];
    NSSize result = reference.frame.size;
    [reference removeFromSuperview];
    return result;
}

static void click(NSView *view, NSPoint down, NSPoint up) {
    for (NSNumber *type in @[@(NSEventTypeLeftMouseDown), @(NSEventTypeLeftMouseUp)]) {
        BOOL start = type.integerValue == NSEventTypeLeftMouseDown;
        NSEvent *event = [NSEvent mouseEventWithType:type.unsignedIntegerValue
            location:start ? down : up modifierFlags:0 timestamp:0 windowNumber:view.window.windowNumber
            context:nil eventNumber:0 clickCount:1 pressure:1];
        if (start) [view mouseDown:event]; else [view mouseUp:event];
    }
}

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        if (@available(macOS 12.0, *)) {
            NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,880,580)
                styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
            NSString *caption = @"Touch ID um zu entsperren";
            NSSize regular = systemIconSize(window.contentView, NSControlSizeRegular);
            NSSize large = systemIconSize(window.contentView, NSControlSizeLarge);
            printf("Touch ID system sizes in points: large %.1f x %.1f, regular %.1f x %.1f\n",
                   large.width, large.height, regular.width, regular.height);
            __block int completed = 0;
            for (int i = 0; i < 2; i++) {
                DMTouchIDPrompt *view = [[DMTouchIDPrompt alloc] initWithContext:[LAContext new]
                    caption:caption completion:^(BOOL approved) { assert(!approved); completed++; }];
                [view attachToWindow:window];
                [window setContentSize:NSMakeSize(710 + i*40, 440)];
                [window.contentView layoutSubtreeIfNeeded];
                NSVisualEffectView *card = view.card;
                NSView *icon = card.subviews.firstObject;
                NSTextField *label = (NSTextField *)card.subviews.lastObject;
                assert(card.subviews.count == 2 && [icon isKindOfClass:LAAuthenticationView.class]);
                assert(!NSIsEmptyRect(icon.frame) && !NSIsEmptyRect(label.frame));
                assert(NSEqualSizes(icon.frame.size, regular));
                assert(NSContainsRect(card.bounds, icon.frame));
                assert(NSWidth(label.frame) >= label.intrinsicContentSize.width);
                assert([label.stringValue isEqualToString:caption] && label.alignment == NSTextAlignmentCenter);
                assert(fabs(NSMidX(card.frame) - NSMidX(view.bounds)) <= 1);
                assert(fabs(NSMidY(card.frame) - NSMidY(view.bounds)) <= 1);
                assert(fabs(NSMidX(icon.frame) - NSMidX(card.bounds)) <= 1);
                assert(fabs(NSMidX(label.frame) - NSMidX(card.bounds)) <= 1);
                assert(card.isFlipped ? NSMaxY(icon.frame) < NSMinY(label.frame)
                                      : NSMinY(icon.frame) > NSMaxY(label.frame));
                NSPoint inside = [view convertPoint:NSMakePoint(NSMidX(card.frame),NSMidY(card.frame)) toView:nil];
                NSPoint outside = NSMakePoint(10,10);
                click(view,inside,inside);
                click(view,inside,outside);
                click(view,outside,inside);
                assert(view.superview && completed == i);
                if (i==0) click(view,outside,outside);
                else [view keyDown:[NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
                    modifierFlags:0 timestamp:0 windowNumber:window.windowNumber context:nil
                    characters:@"\033" charactersIgnoringModifiers:@"\033" isARepeat:NO keyCode:53]];
                [view finish:YES]; // A late biometric reply cannot unlock the item.
                assert(!view.superview && completed == i+1);
            }
            puts("Touch ID: centered UI, outside click, Escape and late reply OK");
        }
    }
    return 0;
}
