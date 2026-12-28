const assert = require("node:assert/strict");
require("tsx/cjs");
function mock(name,exports) {
  const id=require.resolve(name);
  require.cache[id]={id,filename:id,loaded:true,exports};
}
mock("../src/stores",{getStore:()=>({id:"fase-teen"})});
mock("../src/db/products",{getShippingInfo:async()=>[
  {id:11,weightKg:.2,heightCm:4,widthCm:25,lengthCm:30,price:75.25}
]});
mock("../src/db/settings",{getPaymentFees:async()=>({pixPercent:0,cardPercent:0})});
mock("../src/lib/melhor-envio",{getAccessToken:async()=>"test",getUserAgent:()=>"test",ME_URL:"https://partner.test"});
Object.assign(process.env,{STORE_ORIGIN_POSTAL_CODE:"39510000",CORREIOS_ATIVO:"false",
  JT_ATIVO:"false",JT_API_ACCOUNT:"test",JT_API_PASSWORD:"pass",JT_PRIVATE_KEY:"key",JT_CUSTOMER_CODE:"J001"});
const {jtTracking,jtQuotes,JT_DIRECT}=require("../src/lib/jt-express");
const {quoteShipping}=require("../src/lib/shipping-quote");
let partner=true,calls=0;
const valid={cost:"10.74",riskPremiumFee:"1.96",riskPremiumWaybillFee:"12.70",aging:4};
let data=valid;
global.fetch=async(url,opts)=>{
  if(url.startsWith("https://partner.test/")){
    if(!partner) throw Error("offline");
    return Response.json([{id:33,name:"Standard",price:14,delivery_time:5}]);
  }
  calls++;
  assert.equal(new URL(url).hostname,"openapi.jtjms-br.com");
  const b=JSON.parse(new URLSearchParams(opts.body).get("bizContent"));
  assert.equal(opts.headers.apiAccount,"test");
  assert.ok(opts.headers.digest);
  assert.ok(!opts.body.includes("pass"));
  if(url.endsWith("/logistics/trace")){
    assert.equal(b.billCodes,"123456789");
    return Response.json({code:"1",data:[{billCode:b.billCodes,details:[
      {scanTime:"2026-12-26",scanType:"Coleta"},{scanTime:"2026-12-27",scanType:"Em trânsito",desc:"privado"}
    ]}]});
  }
  assert.ok(url.endsWith("/spmComCost/getComCostAndTime"));
  assert.equal(b.insuredAmount,"150.50");
  assert.equal(b.weight,"0.4");
  assert.equal(b.productTypeCode,"EZ");
  assert.ok(b.digest);
  return Response.json({code:data===null?"0":"1",data});
};
async function run(){
  const options=async()=> (await quoteShipping("01001000",[{id:11,quantity:2}])).options;
  assert.equal((await options())[0].id,"33");
  assert.equal(calls,0);
  process.env.JT_ATIVO="true";
  const result=await options();
  assert.equal(result.length,1);
  assert.equal(result[0].id,JT_DIRECT);
  assert.equal(result[0].cost,12.70);
  assert.equal(result[0].deliveryTime,4);
  for(data of [null,{}, {...valid,cost:0},{...valid,aging:-1},{...valid,riskPremiumWaybillFee:"0"},{...valid,riskPremiumWaybillFee:"25"}]){
    assert.equal((await options())[0].id,"33");
  }
  data=valid;
  partner=false;
  assert.equal((await options())[0].id,JT_DIRECT);
  assert.equal(await jtTracking("123456789"),"Em trânsito · 2026-12-27");
  assert.deepEqual(await jtQuotes("39510000","01001000",[{quantity:2,weight:16,insurance_value:20}]),[]);
  console.log("OK J&T direta e Melhor Envio");
}
run().catch(e=>{console.error(e);process.exitCode=1});
