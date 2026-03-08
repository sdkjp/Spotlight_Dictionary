#import <CoreServices/CoreServices.h>
#import <Foundation/Foundation.h>

extern CFArrayRef DCSCopyAvailableDictionaries();
extern CFStringRef DCSDictionaryGetName(DCSDictionaryRef dictionary);
extern CFStringRef DCSCopyTextDefinition(DCSDictionaryRef dictionary,
                                         CFStringRef textString, CFRange range);

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc < 2) {
      printf("{}\n");
      return 0;
    }

    NSString *word = [NSString stringWithUTF8String:argv[1]];
    if (!word || [word length] == 0) {
      printf("{}\n");
      return 0;
    }

    CFArrayRef dictionaries = DCSCopyAvailableDictionaries();
    if (!dictionaries) {
      printf("{}\n");
      return 0;
    }

    NSMutableDictionary *results = [NSMutableDictionary dictionary];
    NSArray *dictArray = (__bridge NSArray *)dictionaries;

    for (id dict in dictArray) {
      DCSDictionaryRef dictRef = (__bridge DCSDictionaryRef)dict;
      CFStringRef nameRef = DCSDictionaryGetName(dictRef);
      NSString *name = nameRef ? (__bridge NSString *)nameRef : @"Unknown";

      CFRange range = CFRangeMake(0, [word length]);
      CFStringRef textRef =
          DCSCopyTextDefinition(dictRef, (__bridge CFStringRef)word, range);

      if (textRef) {
        NSString *text = (__bridge_transfer NSString *)textRef;
        [results setObject:text forKey:name];
      }
    }

    NSError *error = nil;
    NSData *jsonData =
        [NSJSONSerialization dataWithJSONObject:results
                                        options:NSJSONWritingPrettyPrinted
                                          error:&error];
    if (jsonData) {
      NSString *jsonString =
          [[NSString alloc] initWithData:jsonData
                                encoding:NSUTF8StringEncoding];
      printf("%s\n", [jsonString UTF8String]);
    } else {
      printf("{}\n");
    }

    CFRelease(dictionaries);
  }
  return 0;
}
