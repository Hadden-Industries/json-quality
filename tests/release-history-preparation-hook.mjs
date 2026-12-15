// SPDX-License-Identifier: AGPL-3.0-only
/** Replace only external collection for the real checkpoint CLI and target serializer. */
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
const rerun = !!JSON.parse(readFileSync(process.env.RELEASE_HISTORY_FIXTURE))
  .archiveObservation;

const provider = new URL("../scripts/release-provider.js", import.meta.url)
  .href;
const checkpoint = new URL(
  "../scripts/qualified-release-checkpoint.js",
  import.meta.url,
).href;
const collectedProvider = `
  import * as original from ${JSON.stringify(provider)};
  export * from ${JSON.stringify(provider)};
  import {readFileSync} from "node:fs";
  const fixture=JSON.parse(readFileSync(process.env.RELEASE_HISTORY_FIXTURE));
  export function provider(id,n){
    if(Number(id)===fixture.observed.run.id) return Number(n)===1 && fixture.original ? fixture.original : fixture.observed;
    return fixture.providers.find(item=>item.provider.run.id===Number(id)).provider;
  }
  export function effectAttempt(observed,name){return original.effectAttempt(observed,name,provider);}
  export function download(id,n,name){
    if(Number(id)===fixture.observed.run.id) {
      if(name==="archive-observation-"+fixture.observed.run.run_attempt && Number(n)===fixture.observed.run.run_attempt) return {directory:fixture.directory,writerReceipt:fixture.archiveObservation.upload};
      if(name==="effect-archive-1" && fixture.original) return {directory:fixture.directory,writerReceipt:fixture.writerReceipt};
      if(fixture.original) throw new Error("Expected retained writer");
      return {directory:fixture.directory};
    }
    const identity=fixture.artifacts.find(item=>item.name===name);
    const directory=fixture.directory+(name.startsWith("registry-")? "/"+name.replace(/^registry-/,"public-").slice(0,-2):"");
    return {directory,identity};
  }
  export function readEffectHistory(env,scratch){return fixture.original ?
    original.readEffectHistory(env,scratch,null,{
      provider,download,pages:path=>path.includes("/github-release.yml/")?[fixture.observed.run]:[]
    }):[];}
  export function readHistoryRecord(){return {schemaVersion:2, entries:[]};}
  export function readHistoryTarget(){
    if(fixture.retained) return JSON.parse(readFileSync(fixture.retained));
    throw new Error("No earlier qualified target for this publication");
  }
  export function api(path){
    if(path.startsWith("releases/tags/")) return fixture.release;
    if(path.startsWith("actions/artifacts/")) return {expires_at:"2027-01-01T00:00:00Z"};
    throw new Error("Unexpected provider path");
  }
  export function signedTag(){ return fixture.tag; }
  export function gh(){ return "{}"; }
`;
const collectedTarget = `
  export * from ${JSON.stringify(checkpoint)};
  import {readFileSync} from "node:fs";
  export function collectQualifiedTarget(){
    const fixture=JSON.parse(readFileSync(process.env.RELEASE_HISTORY_FIXTURE));
    const record=JSON.parse(readFileSync(fixture.target));
    record.release.assets.forEach((asset,index)=>{asset.id=index+1;});
    return {record,signatureDueBy:"2027-01-01T00:00:00Z"};
  }
`;
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.endsWith("/scripts/prepare-release-history.js") ||
      (rerun &&
        context.parentURL?.endsWith("/scripts/qualified-release-checkpoint.js"))
    ) {
      const source =
        specifier === "./release-provider.js"
          ? collectedProvider
          : !rerun && specifier === "./qualified-release-checkpoint.js"
            ? collectedTarget
            : null;
      if (source)
        return {
          url: "data:text/javascript," + encodeURIComponent(source),
          shortCircuit: true,
        };
    }
    return next(specifier, context);
  },
});
