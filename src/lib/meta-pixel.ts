export const META_PIXEL_ID = "1873259960387056";
export const META_CONSENT_KEY = "fase-teen:advertising-consent";
export const META_CONSENT_EVENT = "fase-teen:advertising-consent-change";

export const pixelBootstrap = `
(function(w,d){
  if(w.fbq) return;
  var pixel = w.fbq = function(){
    if(pixel.callMethod) pixel.callMethod.apply(pixel, arguments);
    else pixel.queue.push(arguments);
  };
  w._fbq = pixel;
  pixel.push = pixel;
  pixel.loaded = true;
  pixel.version = '2.0';
  pixel.queue = [];
  var script = d.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  d.head.appendChild(script);
})(window,document);
fbq('set','autoConfig',false,'${META_PIXEL_ID}');
fbq('init','${META_PIXEL_ID}');
`;
