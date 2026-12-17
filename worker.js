importScripts('omr.js?v=6');
self.onmessage = function (e) {
  var m = e.data;
  var img = { data: new Uint8ClampedArray(m.buffer), width: m.width, height: m.height };
  var r;
  try { r = self.OMR.readSheet(img, m.n); } catch (err) { r = { found: false, error: String(err) }; }
  r.id = m.id;
  self.postMessage(r);
};
