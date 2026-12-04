/**
 * 静态执行脚本，bootstrap 数据单独注入，使 CSP hash 不依赖仓库数据。
 * setState 在一个微任务内合并重复保存；scroll 走 state-patch，只发送 currentRepo/scrollTop。
 * 必须先更新 iframe 内 vesselState，保证之后的完整保存与重开状态一致；宿主在 original-view 合并 patch。
 * 不要为每次滚动调用完整 setState，否则 postMessage 会复制全部 commits、头像及展开详情。
 */
export const originalGraphBridge = `const vesselBootstrap=JSON.parse(document.getElementById('vessel-git-graph-bootstrap').textContent);
  var initialState=vesselBootstrap.initialState,globalState=vesselBootstrap.globalState,workspaceState=vesselBootstrap.workspaceState;
  const vesselToken=vesselBootstrap.token;let vesselState=vesselBootstrap.state;
  let vesselSaveScheduled=false;
  function acquireVsCodeApi(){return{getState:()=>vesselState,setState:value=>{vesselState=value;if(!vesselSaveScheduled){vesselSaveScheduled=true;queueMicrotask(()=>{vesselSaveScheduled=false;parent.postMessage({type:'vessel-git-graph-state',token:vesselToken,state:vesselState},'*')})}},postMessage:message=>parent.postMessage({type:'vessel-git-graph-request',token:vesselToken,message},'*')}}
  window.addEventListener('vessel-git-graph-scroll',event=>{const patch=event.detail;if(!vesselState||patch.currentRepo!==vesselState.currentRepo)return;vesselState.scrollTop=patch.scrollTop;parent.postMessage({type:'vessel-git-graph-state-patch',token:vesselToken,patch},'*')});
  const vesselReportError=message=>parent.postMessage({type:'vessel-git-graph-error',token:vesselToken,message},'*');
  let vesselLayoutFrame=0;
  const vesselLayout=()=>{cancelAnimationFrame(vesselLayoutFrame);vesselLayoutFrame=requestAnimationFrame(()=>window.dispatchEvent(new Event('vessel-git-graph-layout')))};
  window.addEventListener('error',event=>vesselReportError(event.message||'Git Graph script failed'));
  window.addEventListener('unhandledrejection',event=>vesselReportError(String(event.reason)));
  window.addEventListener('message',event=>{if(event.source!==parent||event.data?.token!==vesselToken)return;const data=event.data;
    if(data.type==='vessel-git-graph-response')for(const message of data.messages)window.dispatchEvent(new MessageEvent('message',{data:message}));
    if(data.type==='vessel-git-graph-theme')document.body.className=data.dark?'vscode-dark':'vscode-light';
    if(data.type==='vessel-git-graph-find')document.getElementById('findBtn')?.click();
    if(data.type==='vessel-git-graph-layout')vesselLayout();
  });
  window.addEventListener('load',()=>{vesselLayout();parent.postMessage({type:'vessel-git-graph-ready',token:vesselToken},'*')});`

export const originalGraphScriptForHtml = (script: string) => script.replace(/<\/script/gi, '<\\/script')
