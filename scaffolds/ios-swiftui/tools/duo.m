// Runs inside a booted iPhone Duo simulator (`simctl spawn`) and drives its hinge.
// `simctl` and `devicectl` cannot fold. These are the private HID events behind the Simulator's
// own hinge slider and orientation picker, as documented by agent-device (MIT, Callstack),
// apple/fold-helper/Fold.m. A new Xcode may change them; `read` is how we notice.
//
//   duo hinge <degrees>   0 is closed, 180 is fully open
//   duo rotate <value>    portrait | landscape-left | landscape-right | pud
//   duo read              prints the current hinge angle in degrees
#import <Foundation/Foundation.h>
#import <dlfcn.h>
#import <mach/mach_time.h>
#import <objc/message.h>

extern CFDataRef IOCFSerialize(CFTypeRef object, CFOptionFlags options);
extern CFTypeRef IOHIDEventCreateVendorDefinedEvent(CFAllocatorRef, uint64_t timestamp, uint32_t page,
    uint32_t usage, uint32_t version, const uint8_t *data, CFIndex length, uint32_t options);
extern CFTypeRef IOHIDEventSystemClientCreate(CFAllocatorRef);
extern void IOHIDEventSystemClientDispatchEvent(CFTypeRef client, CFTypeRef event);

static int send(NSString *source, NSString *type, id value) {
  NSDictionary *payload = @{@"provider": @"com.apple.Virtualization.VirtualMachines",
                            @"source": source, @"type": type, @"value": value};
  NSData *data = CFBridgingRelease(IOCFSerialize((__bridge CFTypeRef)payload, 1));
  CFTypeRef client = IOHIDEventSystemClientCreate(NULL);
  CFTypeRef event = IOHIDEventCreateVendorDefinedEvent(NULL, mach_absolute_time(), 0xff61, 0x5b, 0,
                                                       data.bytes, data.length, 0);
  if (!client || !event) return 1;
  IOHIDEventSystemClientDispatchEvent(client, event);
  CFRelease(event);
  CFRelease(client);
  return 0;
}

static int readAngle(void) {
  dlopen("/System/Library/Frameworks/CoreMotion.framework/CoreMotion", RTLD_NOW);
  Class managerClass = NSClassFromString(@"CMAngleManager");
  SEL start = NSSelectorFromString(@"startAngleUpdatesToQueue:handler:");
  if (![managerClass instancesRespondToSelector:start]) return 3;
  id manager = [managerClass new];
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  __block float angle = -1;
  void (^handler)(id) = ^(id sample) {
    if (angle >= 0) return;
    angle = ((float (*)(id, SEL))objc_msgSend)(sample, NSSelectorFromString(@"angleDegrees"));
    dispatch_semaphore_signal(done);
  };
  ((void (*)(id, SEL, id, id))objc_msgSend)(manager, start, [NSOperationQueue new], handler);
  if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC))) return 4;
  printf("%.0f\n", angle);
  return 0;
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    NSString *mode = argc > 1 ? @(argv[1]) : @"";
    if ([mode isEqual:@"hinge"] && argc == 3) return send(@"hinge-slider-control", @"range", @(atof(argv[2])));
    if ([mode isEqual:@"rotate"] && argc == 3) return send(@"orientation-picker-control", @"enum", @(argv[2]));
    if ([mode isEqual:@"read"]) return readAngle();
    fprintf(stderr, "usage: duo hinge <degrees> | rotate <orientation> | read\n");
    return 2;
  }
}
