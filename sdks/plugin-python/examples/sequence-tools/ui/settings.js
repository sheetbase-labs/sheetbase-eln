"use strict";(()=>{var r=()=>document.getElementById("app");var e=r();e.innerHTML=`
  <div class="col" style="max-width:360px">
    <div id="field"></div>
    <div class="muted">Kept in this browser, for you.</div>
  </div>`;var o=sheetbase.ui.select({label:"Windows around the ring",options:["24","48","96"],value:"48",onChange:t=>{sheetbase.setState({windows:Number(t)}),sheetbase.notify("Saved","success")}});e.querySelector("#field").replaceWith(sheetbase.ui.field("Windows around the ring",o));sheetbase.onContext((t,n)=>{o.value=String(n?.windows??48)});})();
