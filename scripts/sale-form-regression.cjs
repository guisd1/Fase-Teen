const assert=require("node:assert/strict")
require("tsx/cjs")
const React=require("react")
let states=[],pos
React.useState=init=>{const i=pos++;if(!(i in states))states[i]=init;return [states[i],v=>states[i]=v]}
React.useRef=()=>({current:null})
function mock(path,exports){const id=require.resolve(path);require.cache[id]={id,loaded:true,exports}}
const dir="../src/app/admin/(painel)/pedidos/novo/"
mock("next/navigation",{useRouter:()=>({})})
mock(dir+"links",{})
mock(dir+"sale",{})
const Sale=require(dir+"SaleForm").default
const products=[{id:1,name:"Vestido",sizes:[{size:"12",stock:4}],colors:["Azul"],price:120,pixPrice:100}]
function flat(t){if(Array.isArray(t))return t.flatMap(flat);if(!t?.props)return [];return [t,...flat(t.props.children)]}
for(const links of [false,true]){
states=[]
function render(){pos=0;return flat(Sale({products,links}))}
function click(text){render().find(e=>e.type==="button"&&e.props.children===text).props.onClick()}
click("+ Adicionar")
assert.equal(render().filter(e=>e.props.children==="Remover").length,1)
click("+ Adicionar")
if(links)render().find(e=>e.type==="select"&&e.props.value==="pix").props.onChange({target:{value:"card"}})
const heading=render().filter(e=>e.type==="h2").at(-1).props.children.join("")
assert.ok(heading.includes(links?"220,00":"200,00"),heading)
click("Remover");click("Remover")
assert.equal(render().filter(e=>e.props.children==="Remover").length,0)
console.log("OK",links,heading)
}
