#import <Foundation/Foundation.h>
#import <Capacitor/Capacitor.h>

CAP_PLUGIN(JubaoDeskIosHostPlugin, "JubaoDeskIosHost",
    CAP_PLUGIN_METHOD(getStatus, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(prepareHost, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(openBroadcastPicker, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(stopHost, CAPPluginReturnPromise);
)
