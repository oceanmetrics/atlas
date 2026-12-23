import{C as e,S as t,a as n,h as r,n as i,o as a,v as o}from"./scale-DJ9HwiLW.js";var s=`
.sc{border-top:1px solid var(--_rim);margin-top:6px;padding:6px 0 2px}
.sc h3{margin:2px 4px 4px;font:inherit;font-weight:600}
.sc .note{margin:2px 4px 6px;font-size:12px;color:var(--_ink)}
.sc .m{all:unset;box-sizing:border-box;display:grid;grid-template-columns:1fr auto;gap:0 10px;width:100%;padding:5px 6px;border-radius:5px;cursor:pointer}
.sc .m:hover:not(:disabled),.sc .m[aria-pressed=true]{background:var(--_tint)}
.sc .m:focus-visible{box-shadow:inset 0 0 0 2px var(--_focus)}
.sc .m[aria-pressed=true] .n{font-weight:600}
.sc .m[aria-pressed=true] .n::before{content:'\\2713  '}
.sc .m:disabled{cursor:not-allowed;opacity:.62}
.sc .v{font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--_strong)}
.sc .w{grid-column:1/-1;font-size:11.5px;color:var(--_ink);overflow-wrap:anywhere}
.sc form{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:4px 6px 2px}
.sc form[hidden],.sc .p[hidden],.sc .note[hidden]{display:none}
.sc label{display:flex;align-items:center;gap:4px;color:var(--_ink)}
.sc input{box-sizing:border-box;width:5.5rem;padding:4px 6px;border:1px solid var(--_edge);border-radius:5px;background:var(--_menu);color:var(--_text);font:inherit;font-size:16px;font-variant-numeric:tabular-nums}
.sc input:focus-visible{outline:2px solid var(--_focus);outline-offset:1px}
.sc input[aria-invalid=true]{border-color:var(--_strong);box-shadow:0 0 0 1px var(--_strong)}
.sc .ap{all:unset;cursor:pointer;padding:4px 12px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--_strong);font-weight:600;color:var(--_strong)}
.sc .ap:focus-visible{outline:2px solid var(--_focus);outline-offset:1px}
.sc .p{flex-basis:100%;margin:0;font-size:12px;color:var(--_strong)}
@media (pointer:fine){.sc input{font-size:inherit}}
`,c=(e,t,n)=>{let r=document.createElement(e);return t&&(r.className=t),n!==void 0&&(r.textContent=n),r};function l(l,u,d){let f=u,p=!1,m=null,h=c(`style`,``);h.textContent=s;let g=c(`div`,`sc`);g.setAttribute(`role`,`group`);let _=c(`h3`,``,i);_.id=`om-ramp-scale-h`,g.setAttribute(`aria-labelledby`,_.id);let v=c(`p`,`note`);g.append(_,v);let y=new Map;for(let e of[`day`,`place`,`dataset`,`custom`]){let t=c(`button`,`m`);t.type=`button`,t.dataset.mode=e;let n=c(`span`,`n`),r=c(`span`,`v`),i=c(`span`,`w`);t.append(n,r,i),t.addEventListener(`click`,()=>k(e)),y.set(e,{b:t,n,v:r,w:i}),g.append(t)}let b=c(`form`,``);b.noValidate=!0,b.setAttribute(`aria-label`,`A custom range`);let x=e=>{let t=c(`label`,``,`${e} `),n=c(`input`,``);return n.inputMode=`decimal`,n.autocomplete=`off`,n.spellcheck=!1,n.name=e.toLowerCase(),t.append(n),{l:t,i:n}},S=x(`Min`),C=x(`Max`),w=c(`span`,`u`),T=c(`button`,`ap`,`Apply`);T.type=`submit`;let E=c(`p`,`p`);E.setAttribute(`role`,`alert`),b.append(S.l,C.l,w,T,E),g.append(b),l.replaceChildren(h,g);let D=()=>e(f.value);function O(){[S.i.value,C.i.value]=a(D().custom??f.drawn),m=null}function k(e){if(e===`custom`){p=!0,O(),A(),S.i.focus({preventScroll:!0});let e=l.parentElement,t=b.getBoundingClientRect(),n=e?.getBoundingClientRect();e&&n&&t.bottom>n.bottom&&(e.scrollTop+=t.bottom-n.bottom+8);return}p=!1,d(t({mode:e,custom:null}))}b.addEventListener(`submit`,e=>{e.preventDefault();let r=n(S.i.value,C.i.value);if(!r.ok){m={field:r.field,message:r.message},A(),(r.field===`min`?S.i:C.i).focus({preventScroll:!0});return}m=null,p=!1,d(t({mode:`custom`,custom:r.range}))});function A(){let e=D(),t=o({...f.context,custom:e.custom},f.modes);for(let[n,i]of y){let a=t.find(e=>e.mode===n);i.b.hidden=!a,a&&(i.n.textContent=a.label,i.v.textContent=a.range?r(a.range,f.context.units??null):``,i.w.textContent=f.note?``:a.detail,i.b.disabled=!!f.note||!!a.disabled,i.b.setAttribute(`aria-pressed`,String(e.mode===n)))}v.hidden=!f.note,v.textContent=f.note?`${f.note}.`:``,b.hidden=!p||!!f.note,w.textContent=f.context.units??``,E.hidden=!m,E.textContent=m?.message??``,S.i.setAttribute(`aria-invalid`,String(m?.field===`min`)),C.i.setAttribute(`aria-invalid`,String(m?.field===`max`))}return p=D().mode===`custom`&&!u.note,p&&O(),A(),{update(e){f=e,f.note&&(p=!1),A()},first:()=>{let e=[...y.values()].map(e=>e.b).filter(e=>!e.hidden&&!e.disabled);return e.find(e=>e.getAttribute(`aria-pressed`)===`true`)??e[0]??null},typing:()=>{let e=l.getRootNode().activeElement;return e===S.i||e===C.i}}}export{l as scaleSection};