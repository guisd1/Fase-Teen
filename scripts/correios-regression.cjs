const assert = require("node:assert/strict");
require("tsx/cjs");
function mock(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename:id, loaded:true, exports };
}
mock("../src/stores", { getStore:()=>({id:"fase-teen"}) });
mock("../src/db/products", { getShippingInfo: async()=>[
  {id:1,weightKg:.25,heightCm:4,widthCm:16,lengthCm:22,price:55}
] });
mock("../src/db/settings", { getPaymentFees:async()=>({pixPercent:0,cardPercent:0}) });
mock("../src/lib/melhor-envio", { getAccessToken:async()=>"mock", getUserAgent:()=>"test", ME_URL:"https://partner.test" });
Object.assign(process.env,{STORE_ORIGIN_POSTAL_CODE:"39510000", CORREIOS_USUARIO:"mock",CORREIOS_CODIGO_API:"mock",
  CORREIOS_CARTAO:"1234567890",CORREIOS_PAC:"03298",CORREIOS_SEDEX:"03220",CORREIOS_ATIVO:"false"});
const {quoteShipping,quoteForLabel}=require("../src/lib/shipping-quote");
const {prePost,labelPdf,postalStatus}=require("../src/lib/correios");
let partner=true, postal=true, calls=0;
global.fetch=async (url,opts)=>{
  if(url.startsWith("https://partner.test/")) {
    if(!partner) throw Error("partner down");
    return Response.json([{id:1,company:{name:"Correios"},name:"PAC",price:25},
      {id:2,company:{name:"Correios"},name:"SEDEX",price:26},{id:33,name:"Standard",price:14}]);
  }
  calls++;
  if(!postal) return new Response(null,{status:503});
  if(url.includes("/token/")) return Response.json({token:"fake"});
  assert.equal(opts.headers.Authorization,"Bearer fake");
  if(url.includes("/prazo/")) return Response.json({prazoEntrega:3});
  if(url.includes("/preco/")){
    const query=new URL(url).searchParams;
    assert.equal(query.get("psObjeto"),"500");
    assert.equal(query.get("altura"),"8");
    return Response.json({pcFinal:url.includes("03298")?"19,83":"39,90"});
  }
  if(url.endsWith("/prepostagens")){
    const body=JSON.parse(opts.body);
    assert.equal(body.codigoServico,"03298");
    assert.equal(body.pesoInformado,"500");
    assert.equal(body.alturaInformada,"8");
    return Response.json({id:"test",codigoObjeto:"AB123456789BR"});
  }
  if(url.endsWith("/assincrono/pdf")) return Response.json({idRecibo:"receipt"});
  if(url.endsWith("/receipt")) return Response.json({dados:Buffer.from("%PDF-test").toString("base64")});
  if(url.includes("/srorastro/")) return Response.json({objetos:[{eventos:[{codigo:"PO",tipo:"01"}]}]});
  throw Error("Unexpected URL");
};
async function run(){
  const args=["01001000",[{id:1,quantity:2}]];
  const ids=async()=> (await quoteShipping(...args)).options.map(o=>o.id);
  assert.deepEqual(await ids(),["33","1","2"]);
  assert.equal(calls,0);
  process.env.CORREIOS_ATIVO="true";
  assert.deepEqual(await ids(),["33","correios-03298","2"]);
  const options=await quoteForLabel(...args);
  assert.equal(options.length,5);
  const pac=options.find(o=>o.id==="correios-03298");
  assert.equal(pac.price,19.83);
  const created=await prePost({address:{cep:args[0],state:"SP"}},{document:"",postalCode:"39510000",state:"MG"},"",pac.id,pac.packages[0],"0".repeat(44));
  assert.equal(created.id,"test");
  assert.match(await labelPdf(created.id),/^data:application\/pdf/);
  assert.equal((await postalStatus(created.id,created.tracking,"generated")).status,"posted");
  partner=false;
  assert.deepEqual(await ids(),["correios-03298","correios-03220"]);
  postal=false;
  await assert.rejects(ids);
  partner=true;
  assert.deepEqual(await ids(),["33","1","2"]);
  console.log("OK Correios + Melhor Envio");
}
run().catch(e=>{console.error(e); process.exitCode=1});
