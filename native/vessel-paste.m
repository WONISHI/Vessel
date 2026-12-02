#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <node_api.h>

static napi_value Fail(napi_env env, const char *message) {
  napi_throw_error(env, NULL, message); return NULL;
}
static BOOL ReadPID(napi_env env, napi_callback_info info, pid_t *pid) {
  size_t count = 1; napi_value argument; int32_t value = 0;
  if (napi_get_cb_info(env, info, &count, &argument, NULL, NULL) != napi_ok || count != 1 ||
      napi_get_value_int32(env, argument, &value) != napi_ok || value <= 0) {
    napi_throw_type_error(env, NULL, "粘贴目标无效"); return NO;
  }
  *pid = value; return YES;
}
static napi_value Activate(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    pid_t pid; if (!ReadPID(env, info, &pid)) return NULL;
    NSRunningApplication *target = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    if (!target || target.terminated) return Fail(env, "原来的输入应用已关闭；内容已复制，可手动粘贴。");
    [target activateWithOptions:0];
    napi_value result; napi_get_undefined(env, &result); return result;
  }
}
static napi_value Frontmost(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    napi_value result; napi_create_int32(env, NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier, &result); return result;
  }
}
static napi_value Paste(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    pid_t pid; if (!ReadPID(env, info, &pid)) return NULL;
    // Runs inside Vessel, so the system checks the app the user actually authorized.
    if (!CGPreflightPostEventAccess()) return Fail(env, "当前 Vessel 没有发送粘贴按键的权限；请检查辅助功能授权，内容已复制，可手动粘贴。");
    if (NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier != pid) return Fail(env, "输入焦点已改变，已取消自动粘贴；内容已复制，可手动粘贴。");
    CGEventRef down = CGEventCreateKeyboardEvent(NULL, 9, true);
    CGEventRef up = CGEventCreateKeyboardEvent(NULL, 9, false);
    if (!down || !up) { if (down) CFRelease(down); if (up) CFRelease(up); return Fail(env, "无法创建粘贴按键事件"); }
    CGEventSetFlags(down, kCGEventFlagMaskCommand); CGEventSetFlags(up, kCGEventFlagMaskCommand);
    CGEventPost(kCGHIDEventTap, down); CGEventPost(kCGHIDEventTap, up);
    CFRelease(down); CFRelease(up);
    napi_value result; napi_get_undefined(env, &result); return result;
  }
}
NAPI_MODULE_INIT() {
  napi_property_descriptor properties[] = {
    { "activate", NULL, Activate, NULL, NULL, NULL, napi_default, NULL },
    { "frontmostPid", NULL, Frontmost, NULL, NULL, NULL, napi_default, NULL },
    { "paste", NULL, Paste, NULL, NULL, NULL, napi_default, NULL }
  };
  napi_define_properties(env, exports, 3, properties); return exports;
}
