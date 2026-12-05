import { readFileSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
const files = readFileSync('/tmp/ignores/json-files.txt','utf8').trim().split('\n')
let changed=0
for (const file of files) {
  const text=readFileSync(file,'utf8')
  const sf=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS)
  const edits=[]
  const visit=(node)=>{
    if(ts.isCallExpression(node)&&node.expression.getText(sf)==='JSON.parse'&&node.arguments.length===1){
      const arg=node.arguments[0]
      if(ts.isCallExpression(arg)&&arg.expression.getText(sf)==='JSON.stringify'&&arg.arguments.length===1){
        edits.push([node.getStart(sf),node.end,`toJson(${arg.arguments[0].getText(sf)})`])
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(sf)
  if(!edits.length) continue
  let next=text
  for(const [a,b,repl] of edits.reverse()) next=next.slice(0,a)+repl+next.slice(b)
  if(!next.includes("from '#/lib/json'")){
    const m=next.match(/^import[\s\S]*?\n(?=\n|(?=const|export|function|type|interface|class))/)
    if(m) next=next.slice(0,m.index)+m[0]+"import { toJson } from '#/lib/json'\n"+next.slice(m.index+m[0].length)
    else next="import { toJson } from '#/lib/json'\n"+next
  }
  writeFileSync(file,next); changed++
}
console.log('changed',changed)
