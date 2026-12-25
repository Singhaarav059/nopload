export type YamlOptions={text:string;sort:boolean;optionalStart:boolean};
type Output={code:string;kept:boolean;sortSkipped:boolean};
type Reply={result:Output}|{error:string};
export function localYaml(options:YamlOptions,signal?:AbortSignal):Promise<Output>{
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const wk=new Worker(new URL("../../worker.ts",import.meta.url),{type:"module"});
    let settled=false;
    const end=()=>{if(settled)return false;settled=true;wk.terminate();signal?.removeEventListener("abort",stop);return true;};
    const stop=()=>{if(end())reject(signal?.reason??new DOMException("Aborted","AbortError"));};
    signal?.addEventListener("abort",stop,{once:true});
    if(signal?.aborted){stop();return;}
    wk.onmessage=({data}:MessageEvent<Reply>)=>{if(!end())return;if("error" in data)reject(new Error(data.error));else resolve(data.result);};
    wk.onerror=(event)=>{if(end())reject(new Error(event.message||"YAML parser worker failed."));};
    wk.onmessageerror=()=>{if(end())reject(new Error("YAML parser worker returned an unreadable result."));};
    try{wk.postMessage({job:"yamlfmt",...options});}catch(e){if(end())reject(e);}
  });
}
