// Only the disposable CI simulator executes these checks. No test hooks or
// test data are compiled into the device app.
#import <TargetConditionals.h>
#if TARGET_OS_SIMULATOR
#import <WebKit/WebKit.h>
#import <UIKit/UIKit.h>

static WKWebView *findWebView(UIView *view) {
    if ([view isKindOfClass:WKWebView.class]) return (WKWebView *)view;
    for (UIView *child in view.subviews) {
        WKWebView *web = findWebView(child);
        if (web) return web;
    }
    return nil;
}

void dm_probe(void) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        WKWebView *web = nil;
        for (UIWindowScene *scene in UIApplication.sharedApplication.connectedScenes) {
            web = findWebView(scene.keyWindow);
            if (web) break;
        }
        if (!web) return dm_probe();
        NSString *phase = NSProcessInfo.processInfo.environment[@"DEMENTIA_IOS_TEST"];
        NSString *result = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/probe.txt"];
        NSString *script = @"const q=s=>document.querySelector(s);"
          "if(q('.startup')){try{const records=await window.__TAURI_INTERNALS__.invoke('load_records');"
            "return 'startup error after loading '+records.length+' records';}catch(e){return 'load_records: '+String(e)}}"
          "if(!q('.workspace'))return 'loading';"
          "if(!document.documentElement.classList.contains('ios'))return 'wrong platform';"
          "if(!crypto.subtle || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)return 'missing web APIs';"
          "const build=q('.buildNumber').textContent;"
          "if(phase==='write' && !window.probeStarted){"
            "window.probeStarted=true;q('.folder').click();"
            "setTimeout(()=>{q('[aria-label=\"New Note\"],[aria-label=\"Neue Notiz\"]').click();"
            "setTimeout(()=>{q('.ProseMirror').focus();document.execCommand('insertText',false,'Dementia Offline 8427')},400)},400);"
          "}"
          "if(q('.row')?.textContent.includes('Dementia Offline 8427'))return 'OK '+build;"
          "return 'waiting '+document.body.innerText.slice(0,200);";
        [web callAsyncJavaScript:script arguments:@{@"phase": phase} inFrame:nil inContentWorld:WKContentWorld.pageWorld
               completionHandler:^(id reply, NSError *error) {
            NSString *text = error ? error.description : [reply description];
            [text writeToFile:result atomically:YES encoding:NSUTF8StringEncoding error:nil];
            if (![text hasPrefix:@"OK "]) dm_probe();
        }];
    });
}
#endif
