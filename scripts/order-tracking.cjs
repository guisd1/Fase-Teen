const assert = require("node:assert/strict");
require("tsx/cjs");
const { statusMessage, orderTracking } = require("../src/lib/order-messages");
const store = {name:"Fase Teen",siteUrl:"https://www.faseteen.com.br"};
const order = {code:"123456",customerName:"Ana Teste",status:"enviado",deliveryMode:"delivery",
  publicToken:"teste",trackingCode:null,label:{company:"J&T Express",tracking:"1234567890123",status:"posted"},
  shipping:{company:"Correios"}};
const message = changes => statusMessage(store,{...order,...changes});
assert.match(message(), /www\.faseteen\.com\.br\/pedido\/teste/);
assert.match(message(), /www\.jtexpress\.com\.br\/trajectoryQuery\?waybillNo=1234567890123/);
assert.match(message(), /Código de rastreio: \*1234567890123\*/);
assert.match(message({label:null,trackingCode:"AB123456789BR"}), /rastreamento\.correios\.com\.br.*objetos=AB123456789BR/);
assert.match(message({label:null,trackingCode:"1234",shipping:{company:"J&T Express"}}), /waybillNo=1234/);
assert.match(message({label:null}), /assim que estiver disponível/);
assert.equal(orderTracking({...order,label:{...order.label,status:"canceled"},trackingCode:order.label.tracking}),null);
assert.doesNotMatch(message({deliveryMode:"pickup"}), /rastreio|jtexpress/);
for(const status of ["preparacao","pendente","entregue","cancelado"]) assert.doesNotMatch(message({status}), /jtexpress/);
console.log("OK");
