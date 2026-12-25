"use strict";(()=>{var n=r=>r.replace(/\s+/g,"").toUpperCase();async function a(r){let t=await fetch("/operations/analyse",{method:"POST",body:JSON.stringify({sequence:r})}),o=await t.json();if(!t.ok)throw new Error(o.error??"That could not be analysed.");return o}var s=()=>document.getElementById("app");var e=s();e.innerHTML=`
  <div class="col">
    <input id="seq" type="text" spellcheck="false" placeholder="Paste a sequence" aria-label="Sequence" />
    <div id="out" class="stats muted">GC content appears here.</div>
    <div id="more"></div>
  </div>`;var i=e.querySelector("#seq"),l=e.querySelector("#out");i.addEventListener("change",async()=>{let r=n(i.value);if(r)try{let t=await a(r);l.textContent=`${t.length} bases \xB7 ${t.gc}% GC`}catch(t){l.textContent=t.message}});e.querySelector("#more").replaceWith(sheetbase.ui.link("Open the library","/plugins/sequence-tools/library",{mono:!1}));})();
