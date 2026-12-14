// SPDX-License-Identifier: AGPL-3.0-only
// @ts-nocheck
// Generated from exported schemas; run npm run build:validators.
"use strict";
exports.validateEvent = validate52;
const schema19 = {"title":"JSON Quality event, schema 7","description":"One delivered event. Absence of the applicable terminal means incomplete delivery. Serialized reference identities are labels, never access capabilities.","type":"object","additionalProperties":false,"required":["schemaVersion","requestId","type"],"properties":{"qualification":{"type":"object","additionalProperties":false,"required":["trustedCommitId","candidateCommitId","scope"],"properties":{"trustedCommitId":{"type":"string","pattern":"^[a-f0-9]{40}$"},"candidateCommitId":{"type":"string","pattern":"^[a-f0-9]{40}$"},"trustedPolicyBlobId":{"type":"string","pattern":"^[a-f0-9]{40}$"},"scope":{"const":"immutable-git-json"}}},"schemaVersion":{"const":7},"requestId":{"type":"string","minLength":1},"type":{"enum":["source","value","finding","terminal","execution","execution-terminal","failure","write-preflight","written","write-terminal","write-failure","nfc-key-collision-risk","normalization-preview-change","normalization-preview-terminal","selection","selection-terminal","format-preview-change","format-preview-terminal","source-excluded","directory-excluded"]},"path":{"type":"string","minLength":1},"source":{"$ref":"#/$defs/sourceReference"},"reference":{"$ref":"#/$defs/valueReference"},"value":{"anyOf":[{"$ref":"#/$defs/valueReference"},{"type":"null"}]},"parent":{"anyOf":[{"$ref":"#/$defs/valueReference"},{"type":"null"}]},"name":{"anyOf":[{"$ref":"#/$defs/valueReference"},{"type":"null"}]},"scope":{"enum":["source","candidate"]},"linkedExpectationsComplete":{"type":"boolean"},"byteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sha256":{"anyOf":[{"type":"string","pattern":"^[a-f0-9]{64}$"},{"type":"null"}]},"ordinal":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"record":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"rawByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sourceByteOffset":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"nfcByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"closed":{"type":"boolean"},"nfcAvailable":{"type":"boolean"},"valueKind":{"enum":["key","string"]},"kind":{"enum":["string","key","number","true","false","null","array","object"]},"severity":{"const":"error"},"phase":{"enum":["bytes","syntax","lint","framing","expectation","presentation"]},"ruleId":{"type":["string","null"]},"messageId":{"type":"string","minLength":1},"arguments":{"type":"object"},"line":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"column":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"endLine":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"endColumn":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"parserComplete":{"type":"boolean"},"rulesComplete":{"type":"boolean"},"semanticRulesApplicable":{"type":"boolean"},"presentationSelected":{"type":"boolean"},"presentationChecked":{"type":"boolean"},"diagnosticsComplete":{"type":"boolean"},"qualityPassed":{"type":"boolean"},"contractSatisfied":{"type":"boolean"},"inventoryComplete":{"type":"boolean"},"sourceObservationsComplete":{"type":"boolean"},"expectedMatched":{"type":["boolean","null"]},"domainAdmission":{"const":"unassessed"},"domainComplete":{"const":false},"findingCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"managedPeakBytes":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"spillTransitionCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"scratchPeakBytes":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"inventoryMemberCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"recordCount":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},{"type":"null"}]},"sourceSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"diagnosticSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"coreSourceInputsSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"linkage":{"type":"object","additionalProperties":false,"required":["containerSource","value","encoding"],"properties":{"containerSource":{"$ref":"#/$defs/sourceReference"},"value":{"$ref":"#/$defs/valueReference"},"encoding":{"enum":["utf8","base64"]}}},"resources":{"type":"object","additionalProperties":false,"required":["admission","runtime"],"properties":{"admission":{"type":"object","additionalProperties":false,"required":["maxPhysicalAndNativeSources","maxSourceBytes","maxTotalSourceBytes","maxNativeLogicalAndTransformedSources","maxRecords","maxDiagnostics","maxPolicyBytes","maxGitOutputBytes","maxToolOutputBytes","maxToolTimeMs","maxGitTimeMs","maxRequestIdCodePoints","maxRequestBytes","maxRequestPathCodePoints","maxHumanPathCodePoints","maxHumanPointerCodePoints"],"properties":{"maxPhysicalAndNativeSources":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxSourceBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxTotalSourceBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxNativeLogicalAndTransformedSources":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxRecords":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxDiagnostics":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxPolicyBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxGitOutputBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxToolOutputBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxToolTimeMs":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxGitTimeMs":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxRequestIdCodePoints":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxRequestBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxRequestPathCodePoints":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxHumanPathCodePoints":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxHumanPointerCodePoints":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]}}},"runtime":{"type":"object","additionalProperties":false,"required":["maxManagedMemoryBytes","maxTemporaryBytes","maxNestingDepth","maxCheckTimeMs","terminationGraceMs"],"properties":{"maxManagedMemoryBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxTemporaryBytes":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxNestingDepth":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"maxCheckTimeMs":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]},"terminationGraceMs":{"anyOf":[{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},{"type":"null"}]}}}}},"code":{"type":"string","minLength":1,"maxLength":256},"message":{"type":"string","minLength":1},"truncated":{"type":"boolean"},"complete":{"type":"boolean"},"operation":{"enum":["check","qualify-git","format","normalize"]},"selectedPathCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"changedPathCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"preflightComplete":{"type":"boolean"},"writesComplete":{"type":"boolean"},"uncertainPath":{"anyOf":[{"type":"string","minLength":1},{"type":"null"}]},"writtenPathCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"configurationOrigin":{"oneOf":[{"type":"object","additionalProperties":false,"properties":{"kind":{"const":"repository-file"},"path":{"const":".json-quality.json"}},"required":["kind","path"]},{"type":"object","additionalProperties":false,"properties":{"kind":{"const":"repository-absence"},"path":{"const":".json-quality.json"}},"required":["kind","path"]},{"type":"object","additionalProperties":false,"properties":{"kind":{"const":"git-blob"},"path":{"const":".json-quality.json"},"commitId":{"type":"string","pattern":"^[a-f0-9]{40}$"},"blobId":{"type":"string","pattern":"^[a-f0-9]{40}$"}},"required":["kind","path","commitId","blobId"]},{"type":"object","additionalProperties":false,"properties":{"kind":{"const":"git-absence"},"path":{"const":".json-quality.json"},"commitId":{"type":"string","pattern":"^[a-f0-9]{40}$"}},"required":["kind","path","commitId"]}]},"defaultPolicySha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"policyResolverInputsSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"configurationBytesSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"policyInputsSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"configurationByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"formatEligible":{"type":"boolean"},"normalizeEligible":{"type":"boolean"},"containerValue":{"$ref":"#/$defs/valueReference"},"priorValue":{"$ref":"#/$defs/valueReference"},"priorLine":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"priorColumn":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"priorEndLine":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"priorEndColumn":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"normalizedSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"normalizedByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sourceByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"pointer":{"type":"string","pattern":"^(?:/(?:[^~/]|~[01])*)*$"},"icuVersion":{"type":"string","minLength":1},"unicodeVersion":{"type":"string","minLength":1},"decodedByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"decodedSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"operationScope":{"type":"object","additionalProperties":false,"required":["kind","policy","completeRepositoryCheck"],"properties":{"kind":{"enum":["repository","selected-files","stdin","immutable-git-json"]},"policy":{"enum":["repository","explicit-contract","trusted-git"]},"completeRepositoryCheck":{"type":"boolean"}},"oneOf":[{"properties":{"kind":{"const":"repository"},"policy":{"const":"repository"}}},{"properties":{"kind":{"const":"selected-files"},"policy":{"const":"repository"},"completeRepositoryCheck":{"const":false}}},{"properties":{"kind":{"const":"stdin"},"policy":{"enum":["repository","explicit-contract"]},"completeRepositoryCheck":{"const":false}}},{"properties":{"kind":{"const":"immutable-git-json"},"policy":{"const":"trusted-git"},"completeRepositoryCheck":{"const":false}}}]},"root":{"type":"string","minLength":1},"inputKind":{"enum":["physical","stdin"]},"selectedSourceCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"completedSourceCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"policyObservationComplete":{"type":"boolean"},"inputComplete":{"type":"boolean"},"changed":{"type":"boolean"},"candidateSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"candidateByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"pattern":{"type":"string","minLength":1},"matchedPath":{"type":"string","minLength":1},"tracked":{"type":"boolean"},"excludedSourceCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"prunedDirectoryCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"selectionBasis":{"enum":["named","all"]},"skippedPathCounts":{"type":"object","additionalProperties":false,"required":["protected","preserved","nonphysical","stream","ignored"],"properties":{"protected":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"preserved":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"nonphysical":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"stream":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"ignored":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"}}},"stage":{"enum":["admission","input","check","preflight","candidate","replacement","cleanup","delivery"]},"candidateKind":{"enum":["physical","logical"]},"normalizationChangesSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"checkedPhysicalSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"selectedPhysicalSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"}},"oneOf":[{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"source":true,"path":true,"scope":true,"linkedExpectationsComplete":true,"byteLength":true,"sha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"type":{"const":"source"},"operationScope":true,"operation":{"const":"check"},"candidateKind":true,"normalizationChangesSha256":true,"sourceSha256":true,"sourceByteLength":true,"changed":true,"inputKind":{"const":"physical"}},"required":["source"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"source":true,"reference":true,"parent":true,"name":true,"ordinal":true,"kind":true,"byteLength":true,"sha256":true,"closed":true,"rawByteLength":true,"sourceByteOffset":true,"nfcAvailable":true,"path":true,"scope":true,"linkedExpectationsComplete":true,"record":true,"nfcByteLength":true,"type":{"const":"value"},"operationScope":false},"required":["source","reference","parent","name","ordinal","kind","byteLength","sha256","closed","rawByteLength","sourceByteOffset","nfcAvailable"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"source":true,"value":true,"severity":true,"phase":true,"ruleId":true,"messageId":true,"arguments":true,"line":true,"column":true,"endLine":true,"endColumn":true,"path":true,"scope":true,"linkedExpectationsComplete":true,"record":true,"type":{"const":"finding"},"operationScope":false},"required":["source","value","severity","phase","ruleId","messageId","arguments","line","column","endLine","endColumn"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"source":true,"parserComplete":true,"rulesComplete":true,"semanticRulesApplicable":true,"presentationSelected":true,"presentationChecked":true,"diagnosticsComplete":true,"domainAdmission":true,"qualityPassed":true,"expectedMatched":true,"contractSatisfied":true,"findingCount":true,"diagnosticSha256":true,"sourceSha256":true,"managedPeakBytes":true,"spillTransitionCount":true,"scratchPeakBytes":true,"path":true,"scope":true,"linkedExpectationsComplete":true,"recordCount":true,"linkage":true,"type":{"const":"terminal"},"formatEligible":true,"normalizeEligible":true,"operationScope":true,"operation":{"const":"check"}},"required":["source","parserComplete","rulesComplete","semanticRulesApplicable","presentationSelected","presentationChecked","diagnosticsComplete","domainAdmission","qualityPassed","expectedMatched","contractSatisfied","findingCount","diagnosticSha256","sourceSha256","managedPeakBytes","spillTransitionCount","scratchPeakBytes","formatEligible","normalizeEligible"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"resources":true,"coreSourceInputsSha256":true,"qualification":true,"type":{"const":"execution"},"configurationOrigin":true,"defaultPolicySha256":true,"policyResolverInputsSha256":true,"policyInputsSha256":true,"configurationBytesSha256":true,"configurationByteLength":true,"operationScope":true,"root":true,"operation":true,"selectionBasis":true},"required":["resources","coreSourceInputsSha256","configurationOrigin","defaultPolicySha256","policyResolverInputsSha256","policyInputsSha256","operationScope","operation"],"allOf":[{"if":{"properties":{"configurationOrigin":{"properties":{"kind":{"enum":["repository-file","git-blob"]}},"type":"object"}}},"then":{"required":["configurationBytesSha256","configurationByteLength"],"properties":{"configurationBytesSha256":true,"configurationByteLength":true}},"else":{"not":{"anyOf":[{"required":["configurationBytesSha256"]},{"required":["configurationByteLength"]}],"properties":{"configurationBytesSha256":true,"configurationByteLength":true}}}}]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"inventoryComplete":{"const":true},"qualification":true,"linkedExpectationsComplete":{"const":true},"sourceObservationsComplete":{"const":true},"diagnosticsComplete":{"const":true},"domainComplete":true,"inventoryMemberCount":true,"qualityPassed":true,"contractSatisfied":true,"type":{"const":"execution-terminal"},"operationScope":true,"root":true,"excludedSourceCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"prunedDirectoryCount":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"operation":true,"selectionBasis":true},"required":["inventoryComplete","linkedExpectationsComplete","sourceObservationsComplete","diagnosticsComplete","domainComplete","inventoryMemberCount","qualityPassed","contractSatisfied","excludedSourceCount","prunedDirectoryCount","operationScope","operation"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"code":true,"message":true,"truncated":true,"type":{"const":"failure"},"operationScope":true,"operation":true,"selectionBasis":true,"stage":true,"writtenPathCount":true,"uncertainPath":true},"required":["code","message","truncated"]},{"type":"object","additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"type":{"const":"write-preflight"},"operation":{"enum":["format","normalize"]},"selectedPathCount":true,"changedPathCount":true,"preflightComplete":{"const":true},"operationScope":true,"selectionBasis":true,"skippedPathCounts":true,"checkedPhysicalSha256":true,"selectedPhysicalSha256":true},"required":["schemaVersion","requestId","type","operation","selectedPathCount","changedPathCount","preflightComplete","operationScope","selectionBasis"]},{"type":"object","additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"type":{"const":"written"},"operation":{"enum":["format","normalize"]},"path":true,"byteLength":true,"sha256":true,"operationScope":false},"required":["schemaVersion","requestId","type","operation","path","byteLength","sha256"]},{"type":"object","additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"type":{"const":"write-terminal"},"operation":{"enum":["format","normalize"]},"selectedPathCount":true,"changedPathCount":true,"complete":{"const":true},"writesComplete":{"const":true},"preflightComplete":{"const":true},"sourceObservationsComplete":{"const":true},"writtenPathCount":true,"qualityPassed":true,"findingCount":true,"operationScope":true,"selectionBasis":true,"skippedPathCounts":true},"required":["schemaVersion","requestId","type","operation","selectedPathCount","changedPathCount","writtenPathCount","complete","writesComplete","preflightComplete","sourceObservationsComplete","qualityPassed","findingCount","operationScope","selectionBasis"]},{"type":"object","additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"type":{"const":"write-failure"},"operation":{"enum":["format","normalize"]},"complete":{"const":false},"preflightComplete":true,"uncertainPath":true,"message":true,"writtenPathCount":true,"operationScope":true,"selectionBasis":true,"skippedPathCounts":true,"code":{"enum":["rewrite-unsafe-source","rewrite-candidate-not-accepted","rewrite-peer-preflight-failed","rewrite-failed","rewrite-protected","rewrite-stale","rewrite-capacity","rewrite-cancelled","rewrite-incomplete","rewrite-dependency"]},"stage":{"enum":["preflight","candidate","replacement"]}},"allOf":[{"if":{"properties":{"stage":{"const":"replacement"}}},"then":{"properties":{"preflightComplete":{"const":true}}},"else":{"properties":{"writtenPathCount":{"const":"0"},"uncertainPath":{"type":"null"}}}},{"if":{"properties":{"stage":{"const":"preflight"}}},"then":{"properties":{"preflightComplete":{"const":false}}}}],"if":{"properties":{"code":{"$ref":"#/$defs/rewriteQualityRefusal"}}},"then":{"properties":{"preflightComplete":{"const":false},"writtenPathCount":{"const":"0"},"uncertainPath":{"type":"null"}}},"required":["schemaVersion","requestId","type","operation","complete","preflightComplete","writtenPathCount","uncertainPath","stage","message","operationScope","selectionBasis","code"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"source":true,"path":true,"scope":true,"linkedExpectationsComplete":true,"record":true,"containerValue":true,"value":true,"priorValue":true,"line":true,"column":true,"endLine":true,"endColumn":true,"priorLine":true,"priorColumn":true,"priorEndLine":true,"priorEndColumn":true,"normalizedSha256":true,"normalizedByteLength":true,"type":{"const":"nfc-key-collision-risk"},"operationScope":false},"required":["schemaVersion","requestId","source","containerValue","value","priorValue","line","column","endLine","endColumn","priorLine","priorColumn","priorEndLine","priorEndColumn","normalizedSha256","normalizedByteLength"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"operation":{"const":"normalize"},"path":true,"sourceSha256":true,"sourceByteLength":true,"sourceByteOffset":true,"rawByteLength":true,"pointer":true,"valueKind":true,"normalizedSha256":true,"normalizedByteLength":true,"coreSourceInputsSha256":true,"icuVersion":true,"unicodeVersion":true,"type":{"const":"normalization-preview-change"},"decodedByteLength":true,"decodedSha256":true,"operationScope":false},"required":["schemaVersion","requestId","operation","path","sourceSha256","sourceByteLength","sourceByteOffset","rawByteLength","pointer","valueKind","normalizedSha256","normalizedByteLength","coreSourceInputsSha256","icuVersion","unicodeVersion","decodedByteLength","decodedSha256"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"operation":{"const":"normalize"},"complete":{"const":true},"preflightComplete":true,"sourceObservationsComplete":{"const":true},"selectedPathCount":true,"changedPathCount":true,"qualityPassed":true,"findingCount":true,"message":true,"type":{"const":"normalization-preview-terminal"},"coreSourceInputsSha256":true,"icuVersion":true,"unicodeVersion":true,"operationScope":true,"selectionBasis":true,"skippedPathCounts":true,"code":{"$ref":"#/$defs/rewriteQualityRefusal"}},"required":["schemaVersion","requestId","operation","complete","preflightComplete","sourceObservationsComplete","coreSourceInputsSha256","icuVersion","unicodeVersion","operationScope","selectionBasis"],"allOf":[{"if":{"properties":{"preflightComplete":{"const":true}}},"then":{"required":["selectedPathCount","changedPathCount","qualityPassed","findingCount"],"not":{"anyOf":[{"required":["message"]},{"required":["code"]}],"properties":{"message":true,"code":true}}},"else":{"required":["code","message"]}}]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"operationScope":{"type":"object","additionalProperties":false,"required":["kind","policy","completeRepositoryCheck"],"properties":{"kind":{"enum":["selected-files","stdin"]},"policy":{"const":"repository"},"completeRepositoryCheck":{"const":false}},"oneOf":[{"properties":{"kind":{"const":"repository"},"policy":{"const":"repository"}}},{"properties":{"kind":{"const":"selected-files"},"policy":{"const":"repository"},"completeRepositoryCheck":{"const":false}}},{"properties":{"kind":{"const":"stdin"},"policy":{"enum":["repository","explicit-contract"]},"completeRepositoryCheck":{"const":false}}},{"properties":{"kind":{"const":"immutable-git-json"},"policy":{"const":"trusted-git"},"completeRepositoryCheck":{"const":false}}}]},"root":true,"inputKind":true,"selectedSourceCount":true,"resources":true,"configurationOrigin":{"type":"object","properties":{"kind":{"enum":["repository-file","repository-absence"]}}},"defaultPolicySha256":true,"policyResolverInputsSha256":true,"configurationBytesSha256":true,"configurationByteLength":true,"policyInputsSha256":true,"coreSourceInputsSha256":true,"type":{"const":"selection"},"operation":{"enum":["check","format","normalize"]},"selectionBasis":true},"required":["schemaVersion","requestId","type","operationScope","root","inputKind","selectedSourceCount","resources","configurationOrigin","defaultPolicySha256","policyResolverInputsSha256","policyInputsSha256","coreSourceInputsSha256","operation"],"allOf":[{"if":{"properties":{"configurationOrigin":{"properties":{"kind":{"enum":["repository-file","git-blob"]}},"type":"object"}}},"then":{"required":["configurationBytesSha256","configurationByteLength"],"properties":{"configurationBytesSha256":true,"configurationByteLength":true}},"else":{"not":{"anyOf":[{"required":["configurationBytesSha256"]},{"required":["configurationByteLength"]}],"properties":{"configurationBytesSha256":true,"configurationByteLength":true}}}}]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"operationScope":{"type":"object","additionalProperties":false,"required":["kind","policy","completeRepositoryCheck"],"properties":{"kind":{"enum":["selected-files","stdin"]},"policy":{"const":"repository"},"completeRepositoryCheck":{"const":false}},"oneOf":[{"properties":{"kind":{"const":"repository"},"policy":{"const":"repository"}}},{"properties":{"kind":{"const":"selected-files"},"policy":{"const":"repository"},"completeRepositoryCheck":{"const":false}}},{"properties":{"kind":{"const":"stdin"},"policy":{"enum":["repository","explicit-contract"]},"completeRepositoryCheck":{"const":false}}},{"properties":{"kind":{"const":"immutable-git-json"},"policy":{"const":"trusted-git"},"completeRepositoryCheck":{"const":false}}}]},"root":true,"inputKind":true,"selectedSourceCount":true,"completedSourceCount":true,"complete":{"const":true},"diagnosticsComplete":{"const":true},"qualityPassed":true,"contractSatisfied":true,"policyObservationComplete":{"const":true},"sourceObservationsComplete":true,"inputComplete":true,"findingCount":true,"coreSourceInputsSha256":true,"type":{"const":"selection-terminal"},"operation":{"enum":["check"]}},"required":["schemaVersion","requestId","type","operationScope","inputKind","selectedSourceCount","completedSourceCount","complete","diagnosticsComplete","qualityPassed","contractSatisfied","policyObservationComplete","operation"],"allOf":[{"if":{"properties":{"inputKind":{"const":"physical"}}},"then":{"required":["sourceObservationsComplete"],"properties":{"sourceObservationsComplete":{"const":true}},"not":{"required":["inputComplete"],"properties":{"inputComplete":true}}},"else":{"required":["inputComplete"],"properties":{"inputComplete":{"const":true}},"not":{"required":["sourceObservationsComplete"],"properties":{"sourceObservationsComplete":true}}}}]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"operationScope":false,"operation":{"const":"format"},"path":true,"changed":true,"sourceSha256":true,"sourceByteLength":true,"candidateSha256":true,"candidateByteLength":true,"coreSourceInputsSha256":true,"icuVersion":true,"unicodeVersion":true,"type":{"const":"format-preview-change"}},"required":["schemaVersion","requestId","type","operation","path","changed","sourceSha256","sourceByteLength","candidateSha256","candidateByteLength","coreSourceInputsSha256","icuVersion","unicodeVersion"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"operation":{"const":"format"},"complete":{"const":true},"preflightComplete":true,"sourceObservationsComplete":{"const":true},"selectedPathCount":true,"changedPathCount":true,"qualityPassed":true,"findingCount":true,"message":true,"type":{"const":"format-preview-terminal"},"coreSourceInputsSha256":true,"icuVersion":true,"unicodeVersion":true,"operationScope":true,"selectionBasis":true,"skippedPathCounts":true,"code":{"$ref":"#/$defs/rewriteQualityRefusal"}},"required":["schemaVersion","requestId","operation","complete","preflightComplete","sourceObservationsComplete","coreSourceInputsSha256","icuVersion","unicodeVersion","operationScope","selectionBasis"],"allOf":[{"if":{"properties":{"preflightComplete":{"const":true}}},"then":{"required":["selectedPathCount","changedPathCount","qualityPassed","findingCount"],"not":{"anyOf":[{"required":["message"]},{"required":["code"]}],"properties":{"message":true,"code":true}}},"else":{"required":["code","message"]}}]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"type":{"const":"source-excluded"},"path":{"type":"string","minLength":1},"pattern":{"type":"string","minLength":1},"matchedPath":{"type":"string","minLength":1},"tracked":{"type":"boolean"}},"required":["schemaVersion","requestId","type","path","pattern","matchedPath","tracked"]},{"additionalProperties":false,"properties":{"schemaVersion":true,"requestId":true,"type":{"const":"directory-excluded"},"path":{"type":"string","minLength":1},"pattern":{"type":"string","minLength":1},"matchedPath":{"type":"string","minLength":1}},"required":["schemaVersion","requestId","type","path","pattern","matchedPath"]}],"$schema":"https://json-schema.org/draft/2020-12/schema","$id":"https://github.com/Hadden-Industries/json-quality/schema/event/v7","$defs":{"rewriteQualityRefusal":{"description":"Typed quality refusals before any replacement.","enum":["rewrite-unsafe-source","rewrite-candidate-not-accepted","rewrite-peer-preflight-failed"]},"valueReference":{"type":"object","additionalProperties":false,"required":["kind","referenceId"],"properties":{"kind":{"const":"value"},"referenceId":{"type":"string","pattern":"^[a-f0-9-]{36}:value:[1-9][0-9]*$"},"byteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sha256":{"anyOf":[{"type":"string","pattern":"^[a-f0-9]{64}$"},{"type":"null"}]},"ordinal":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"record":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"rawByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sourceByteOffset":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"nfcByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"closed":{"type":"boolean"},"nfcAvailable":{"type":"boolean"},"valueKind":{"enum":["string","key","number","true","false","null","array","object"]}}},"sourceReference":{"type":"object","additionalProperties":false,"required":["kind","referenceId"],"properties":{"kind":{"const":"source"},"referenceId":{"type":"string","pattern":"^[a-f0-9-]{36}:source:[1-9][0-9]*$"},"byteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sha256":{"type":"string","pattern":"^[a-f0-9]{64}$"}}}},"discriminator":{"propertyName":"type"}};
const func3 = Object.prototype.hasOwnProperty;
const func1 = (function codePointLength(text) {
  let count = 0;
  for (let index = 0; index < text.length; index++) {
    if (text.codePointAt(index) > 0xffff) index++;
    count++;
  }
  return count;
});
const pattern3 = new RegExp("^[a-f0-9]{40}$", "u");
const pattern12 = new RegExp("^[a-f0-9]{64}$", "u");
const pattern11 = new RegExp("^(?:/(?:[^~/]|~[01])*)*$", "u");
const schema20 = {"type":"object","additionalProperties":false,"required":["kind","referenceId"],"properties":{"kind":{"const":"source"},"referenceId":{"type":"string","pattern":"^[a-f0-9-]{36}:source:[1-9][0-9]*$"},"byteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sha256":{"type":"string","pattern":"^[a-f0-9]{64}$"}}};
const pattern6 = new RegExp("^[a-f0-9-]{36}:source:[1-9][0-9]*$", "u");
const schema25 = {"description":"Canonical unsigned decimal integer, at most UINT64_MAX. Native storage and operation-specific ranges are checked independently.","type":"string","pattern":"^(?:0|[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$","maxLength":20};
const pattern18 = new RegExp("^(?:0|[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$", "u");

function validate77(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
let vErrors = null;
let errors = 0;
const evaluated0 = validate77.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
if(errors === 0){
if(typeof data === "string"){
if(func1(data) > 20){
validate77.errors = [{instancePath,schemaPath:"#/maxLength",keyword:"maxLength",params:{limit: 20},message:"must NOT have more than 20 characters"}];
return false;
}
else {
if(!pattern18.test(data)){
validate77.errors = [{instancePath,schemaPath:"#/pattern",keyword:"pattern",params:{pattern: "^(?:0|[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$"},message:"must match pattern \""+"^(?:0|[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$"+"\""}];
return false;
}
}
}
else {
validate77.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
validate77.errors = vErrors;
return errors === 0;
}
validate77.evaluated = {"dynamicProps":false,"dynamicItems":false};


function validate53(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
let vErrors = null;
let errors = 0;
const evaluated0 = validate53.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if(((data.kind === undefined) && (missing0 = "kind")) || ((data.referenceId === undefined) && (missing0 = "referenceId"))){
validate53.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!((((key0 === "kind") || (key0 === "referenceId")) || (key0 === "byteLength")) || (key0 === "sha256"))){
validate53.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.kind !== undefined){
const _errs2 = errors;
if("source" !== data.kind){
validate53.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/const",keyword:"const",params:{allowedValue: "source"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs2 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.referenceId !== undefined){
let data1 = data.referenceId;
const _errs3 = errors;
if(errors === _errs3){
if(typeof data1 === "string"){
if(!pattern6.test(data1)){
validate53.errors = [{instancePath:instancePath+"/referenceId",schemaPath:"#/properties/referenceId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9-]{36}:source:[1-9][0-9]*$"},message:"must match pattern \""+"^[a-f0-9-]{36}:source:[1-9][0-9]*$"+"\""}];
return false;
}
}
else {
validate53.errors = [{instancePath:instancePath+"/referenceId",schemaPath:"#/properties/referenceId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs3 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.byteLength !== undefined){
const _errs5 = errors;
if(!(validate77(data.byteLength, {instancePath:instancePath+"/byteLength",parentData:data,parentDataProperty:"byteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs5 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sha256 !== undefined){
let data3 = data.sha256;
const _errs6 = errors;
if(errors === _errs6){
if(typeof data3 === "string"){
if(!pattern12.test(data3)){
validate53.errors = [{instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate53.errors = [{instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
}
}
}
}
}
}
else {
validate53.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate53.errors = vErrors;
return errors === 0;
}
validate53.evaluated = {"props":true,"dynamicProps":false,"dynamicItems":false};

const schema31 = {"type":"object","additionalProperties":false,"required":["kind","referenceId"],"properties":{"kind":{"const":"value"},"referenceId":{"type":"string","pattern":"^[a-f0-9-]{36}:value:[1-9][0-9]*$"},"byteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sha256":{"anyOf":[{"type":"string","pattern":"^[a-f0-9]{64}$"},{"type":"null"}]},"ordinal":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"record":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/positiveIntegerText"},"rawByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"sourceByteOffset":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"nfcByteLength":{"$ref":"https://github.com/Hadden-Industries/json-quality/schema/configuration/v4#/$defs/unsignedIntegerText"},"closed":{"type":"boolean"},"nfcAvailable":{"type":"boolean"},"valueKind":{"enum":["string","key","number","true","false","null","array","object"]}}};
const pattern28 = new RegExp("^[a-f0-9-]{36}:value:[1-9][0-9]*$", "u");
const schema24 = {"description":"Canonical positive decimal integer, at most UINT64_MAX. Native storage and operation-specific ranges are checked independently.","type":"string","pattern":"^(?:[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$","maxLength":20};
const pattern13 = new RegExp("^(?:[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$", "u");

function validate83(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
let vErrors = null;
let errors = 0;
const evaluated0 = validate83.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
if(errors === 0){
if(typeof data === "string"){
if(func1(data) > 20){
validate83.errors = [{instancePath,schemaPath:"#/maxLength",keyword:"maxLength",params:{limit: 20},message:"must NOT have more than 20 characters"}];
return false;
}
else {
if(!pattern13.test(data)){
validate83.errors = [{instancePath,schemaPath:"#/pattern",keyword:"pattern",params:{pattern: "^(?:[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$"},message:"must match pattern \""+"^(?:[1-9][0-9]{0,18}|1[0-7][0-9]{18}|18[0-3][0-9]{17}|184[0-3][0-9]{16}|1844[0-5][0-9]{15}|18446[0-6][0-9]{14}|184467[0-3][0-9]{13}|1844674[0-3][0-9]{12}|184467440[0-6][0-9]{10}|1844674407[0-2][0-9]{9}|18446744073[0-6][0-9]{8}|1844674407370[0-8][0-9]{6}|18446744073709[0-4][0-9]{5}|184467440737095[0-4][0-9]{4}|18446744073709550[0-9]{3}|18446744073709551[0-5][0-9]{2}|1844674407370955160[0-9]{1}|1844674407370955161[0-4]|18446744073709551615)$"+"\""}];
return false;
}
}
}
else {
validate83.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
validate83.errors = vErrors;
return errors === 0;
}
validate83.evaluated = {"dynamicProps":false,"dynamicItems":false};


function validate80(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
let vErrors = null;
let errors = 0;
const evaluated0 = validate80.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if(((data.kind === undefined) && (missing0 = "kind")) || ((data.referenceId === undefined) && (missing0 = "referenceId"))){
validate80.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(func3.call(schema31.properties, key0))){
validate80.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.kind !== undefined){
const _errs2 = errors;
if("value" !== data.kind){
validate80.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/const",keyword:"const",params:{allowedValue: "value"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs2 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.referenceId !== undefined){
let data1 = data.referenceId;
const _errs3 = errors;
if(errors === _errs3){
if(typeof data1 === "string"){
if(!pattern28.test(data1)){
validate80.errors = [{instancePath:instancePath+"/referenceId",schemaPath:"#/properties/referenceId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9-]{36}:value:[1-9][0-9]*$"},message:"must match pattern \""+"^[a-f0-9-]{36}:value:[1-9][0-9]*$"+"\""}];
return false;
}
}
else {
validate80.errors = [{instancePath:instancePath+"/referenceId",schemaPath:"#/properties/referenceId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs3 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.byteLength !== undefined){
const _errs5 = errors;
if(!(validate77(data.byteLength, {instancePath:instancePath+"/byteLength",parentData:data,parentDataProperty:"byteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs5 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sha256 !== undefined){
let data3 = data.sha256;
const _errs6 = errors;
const _errs7 = errors;
let valid1 = false;
const _errs8 = errors;
if(errors === _errs8){
if(typeof data3 === "string"){
if(!pattern12.test(data3)){
const err0 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf/0/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
}
else {
const err1 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
}
}
var _valid0 = _errs8 === errors;
valid1 = valid1 || _valid0;
const _errs10 = errors;
if(data3 !== null){
const err2 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
}
var _valid0 = _errs10 === errors;
valid1 = valid1 || _valid0;
if(!valid1){
const err3 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
validate80.errors = vErrors;
return false;
}
else {
errors = _errs7;
if(vErrors !== null){
if(_errs7){
vErrors.length = _errs7;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.ordinal !== undefined){
const _errs12 = errors;
if(!(validate77(data.ordinal, {instancePath:instancePath+"/ordinal",parentData:data,parentDataProperty:"ordinal",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs12 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.record !== undefined){
const _errs13 = errors;
if(!(validate83(data.record, {instancePath:instancePath+"/record",parentData:data,parentDataProperty:"record",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs13 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.rawByteLength !== undefined){
const _errs14 = errors;
if(!(validate77(data.rawByteLength, {instancePath:instancePath+"/rawByteLength",parentData:data,parentDataProperty:"rawByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs14 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sourceByteOffset !== undefined){
const _errs15 = errors;
if(!(validate77(data.sourceByteOffset, {instancePath:instancePath+"/sourceByteOffset",parentData:data,parentDataProperty:"sourceByteOffset",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs15 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.nfcByteLength !== undefined){
const _errs16 = errors;
if(!(validate77(data.nfcByteLength, {instancePath:instancePath+"/nfcByteLength",parentData:data,parentDataProperty:"nfcByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs16 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.closed !== undefined){
const _errs17 = errors;
if(typeof data.closed !== "boolean"){
validate80.errors = [{instancePath:instancePath+"/closed",schemaPath:"#/properties/closed/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs17 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.nfcAvailable !== undefined){
const _errs19 = errors;
if(typeof data.nfcAvailable !== "boolean"){
validate80.errors = [{instancePath:instancePath+"/nfcAvailable",schemaPath:"#/properties/nfcAvailable/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs19 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.valueKind !== undefined){
let data11 = data.valueKind;
const _errs21 = errors;
if(!((((((((data11 === "string") || (data11 === "key")) || (data11 === "number")) || (data11 === "true")) || (data11 === "false")) || (data11 === "null")) || (data11 === "array")) || (data11 === "object"))){
validate80.errors = [{instancePath:instancePath+"/valueKind",schemaPath:"#/properties/valueKind/enum",keyword:"enum",params:{allowedValues: schema31.properties.valueKind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs21 === errors;
}
else {
var valid0 = true;
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
else {
validate80.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate80.errors = vErrors;
return errors === 0;
}
validate80.evaluated = {"props":true,"dynamicProps":false,"dynamicItems":false};

const schema33 = {"description":"Typed quality refusals before any replacement.","enum":["rewrite-unsafe-source","rewrite-candidate-not-accepted","rewrite-peer-preflight-failed"]};

function validate156(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
let vErrors = null;
let errors = 0;
const evaluated0 = validate156.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
if(!(((data === "rewrite-unsafe-source") || (data === "rewrite-candidate-not-accepted")) || (data === "rewrite-peer-preflight-failed"))){
validate156.errors = [{instancePath,schemaPath:"#/enum",keyword:"enum",params:{allowedValues: schema33.enum},message:"must be equal to one of the allowed values"}];
return false;
}
validate156.errors = vErrors;
return errors === 0;
}
validate156.evaluated = {"dynamicProps":false,"dynamicItems":false};


function validate52(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
/*# sourceURL="https://github.com/Hadden-Industries/json-quality/schema/event/v7" */;
let vErrors = null;
let errors = 0;
const evaluated0 = validate52.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((data.schemaVersion === undefined) && (missing0 = "schemaVersion")) || ((data.requestId === undefined) && (missing0 = "requestId"))) || ((data.type === undefined) && (missing0 = "type"))){
validate52.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs2 = errors;
for(const key0 in data){
if(!(func3.call(schema19.properties, key0))){
validate52.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs2 === errors){
if(data.qualification !== undefined){
let data0 = data.qualification;
const _errs3 = errors;
if(errors === _errs3){
if(data0 && typeof data0 == "object" && !Array.isArray(data0)){
let missing1;
if((((data0.trustedCommitId === undefined) && (missing1 = "trustedCommitId")) || ((data0.candidateCommitId === undefined) && (missing1 = "candidateCommitId"))) || ((data0.scope === undefined) && (missing1 = "scope"))){
validate52.errors = [{instancePath:instancePath+"/qualification",schemaPath:"#/properties/qualification/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}];
return false;
}
else {
const _errs5 = errors;
for(const key1 in data0){
if(!((((key1 === "trustedCommitId") || (key1 === "candidateCommitId")) || (key1 === "trustedPolicyBlobId")) || (key1 === "scope"))){
validate52.errors = [{instancePath:instancePath+"/qualification",schemaPath:"#/properties/qualification/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs5 === errors){
if(data0.trustedCommitId !== undefined){
let data1 = data0.trustedCommitId;
const _errs6 = errors;
if(errors === _errs6){
if(typeof data1 === "string"){
if(!pattern3.test(data1)){
validate52.errors = [{instancePath:instancePath+"/qualification/trustedCommitId",schemaPath:"#/properties/qualification/properties/trustedCommitId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{40}$"},message:"must match pattern \""+"^[a-f0-9]{40}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/qualification/trustedCommitId",schemaPath:"#/properties/qualification/properties/trustedCommitId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid1 = _errs6 === errors;
}
else {
var valid1 = true;
}
if(valid1){
if(data0.candidateCommitId !== undefined){
let data2 = data0.candidateCommitId;
const _errs8 = errors;
if(errors === _errs8){
if(typeof data2 === "string"){
if(!pattern3.test(data2)){
validate52.errors = [{instancePath:instancePath+"/qualification/candidateCommitId",schemaPath:"#/properties/qualification/properties/candidateCommitId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{40}$"},message:"must match pattern \""+"^[a-f0-9]{40}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/qualification/candidateCommitId",schemaPath:"#/properties/qualification/properties/candidateCommitId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid1 = _errs8 === errors;
}
else {
var valid1 = true;
}
if(valid1){
if(data0.trustedPolicyBlobId !== undefined){
let data3 = data0.trustedPolicyBlobId;
const _errs10 = errors;
if(errors === _errs10){
if(typeof data3 === "string"){
if(!pattern3.test(data3)){
validate52.errors = [{instancePath:instancePath+"/qualification/trustedPolicyBlobId",schemaPath:"#/properties/qualification/properties/trustedPolicyBlobId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{40}$"},message:"must match pattern \""+"^[a-f0-9]{40}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/qualification/trustedPolicyBlobId",schemaPath:"#/properties/qualification/properties/trustedPolicyBlobId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid1 = _errs10 === errors;
}
else {
var valid1 = true;
}
if(valid1){
if(data0.scope !== undefined){
const _errs12 = errors;
if("immutable-git-json" !== data0.scope){
validate52.errors = [{instancePath:instancePath+"/qualification/scope",schemaPath:"#/properties/qualification/properties/scope/const",keyword:"const",params:{allowedValue: "immutable-git-json"},message:"must be equal to constant"}];
return false;
}
var valid1 = _errs12 === errors;
}
else {
var valid1 = true;
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/qualification",schemaPath:"#/properties/qualification/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs3 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.schemaVersion !== undefined){
const _errs13 = errors;
if(7 !== data.schemaVersion){
validate52.errors = [{instancePath:instancePath+"/schemaVersion",schemaPath:"#/properties/schemaVersion/const",keyword:"const",params:{allowedValue: 7},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs13 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.requestId !== undefined){
let data6 = data.requestId;
const _errs14 = errors;
if(errors === _errs14){
if(typeof data6 === "string"){
if(func1(data6) < 1){
validate52.errors = [{instancePath:instancePath+"/requestId",schemaPath:"#/properties/requestId/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/requestId",schemaPath:"#/properties/requestId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs14 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.type !== undefined){
let data7 = data.type;
const _errs16 = errors;
if(!((((((((((((((((((((data7 === "source") || (data7 === "value")) || (data7 === "finding")) || (data7 === "terminal")) || (data7 === "execution")) || (data7 === "execution-terminal")) || (data7 === "failure")) || (data7 === "write-preflight")) || (data7 === "written")) || (data7 === "write-terminal")) || (data7 === "write-failure")) || (data7 === "nfc-key-collision-risk")) || (data7 === "normalization-preview-change")) || (data7 === "normalization-preview-terminal")) || (data7 === "selection")) || (data7 === "selection-terminal")) || (data7 === "format-preview-change")) || (data7 === "format-preview-terminal")) || (data7 === "source-excluded")) || (data7 === "directory-excluded"))){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/properties/type/enum",keyword:"enum",params:{allowedValues: schema19.properties.type.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs16 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.path !== undefined){
let data8 = data.path;
const _errs17 = errors;
if(errors === _errs17){
if(typeof data8 === "string"){
if(func1(data8) < 1){
validate52.errors = [{instancePath:instancePath+"/path",schemaPath:"#/properties/path/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/path",schemaPath:"#/properties/path/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs17 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.source !== undefined){
const _errs19 = errors;
if(!(validate53(data.source, {instancePath:instancePath+"/source",parentData:data,parentDataProperty:"source",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate53.errors : vErrors.concat(validate53.errors);
errors = vErrors.length;
}
var valid0 = _errs19 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.reference !== undefined){
const _errs20 = errors;
if(!(validate80(data.reference, {instancePath:instancePath+"/reference",parentData:data,parentDataProperty:"reference",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var valid0 = _errs20 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.value !== undefined){
let data11 = data.value;
const _errs21 = errors;
const _errs22 = errors;
let valid2 = false;
const _errs23 = errors;
if(!(validate80(data11, {instancePath:instancePath+"/value",parentData:data,parentDataProperty:"value",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var _valid0 = _errs23 === errors;
valid2 = valid2 || _valid0;
const _errs24 = errors;
if(data11 !== null){
const err0 = {instancePath:instancePath+"/value",schemaPath:"#/properties/value/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
var _valid0 = _errs24 === errors;
valid2 = valid2 || _valid0;
if(!valid2){
const err1 = {instancePath:instancePath+"/value",schemaPath:"#/properties/value/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs22;
if(vErrors !== null){
if(_errs22){
vErrors.length = _errs22;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs21 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.parent !== undefined){
let data12 = data.parent;
const _errs26 = errors;
const _errs27 = errors;
let valid3 = false;
const _errs28 = errors;
if(!(validate80(data12, {instancePath:instancePath+"/parent",parentData:data,parentDataProperty:"parent",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var _valid1 = _errs28 === errors;
valid3 = valid3 || _valid1;
const _errs29 = errors;
if(data12 !== null){
const err2 = {instancePath:instancePath+"/parent",schemaPath:"#/properties/parent/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
}
var _valid1 = _errs29 === errors;
valid3 = valid3 || _valid1;
if(!valid3){
const err3 = {instancePath:instancePath+"/parent",schemaPath:"#/properties/parent/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs27;
if(vErrors !== null){
if(_errs27){
vErrors.length = _errs27;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs26 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.name !== undefined){
let data13 = data.name;
const _errs31 = errors;
const _errs32 = errors;
let valid4 = false;
const _errs33 = errors;
if(!(validate80(data13, {instancePath:instancePath+"/name",parentData:data,parentDataProperty:"name",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var _valid2 = _errs33 === errors;
valid4 = valid4 || _valid2;
const _errs34 = errors;
if(data13 !== null){
const err4 = {instancePath:instancePath+"/name",schemaPath:"#/properties/name/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err4];
}
else {
vErrors.push(err4);
}
errors++;
}
var _valid2 = _errs34 === errors;
valid4 = valid4 || _valid2;
if(!valid4){
const err5 = {instancePath:instancePath+"/name",schemaPath:"#/properties/name/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err5];
}
else {
vErrors.push(err5);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs32;
if(vErrors !== null){
if(_errs32){
vErrors.length = _errs32;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs31 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.scope !== undefined){
let data14 = data.scope;
const _errs36 = errors;
if(!((data14 === "source") || (data14 === "candidate"))){
validate52.errors = [{instancePath:instancePath+"/scope",schemaPath:"#/properties/scope/enum",keyword:"enum",params:{allowedValues: schema19.properties.scope.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs36 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.linkedExpectationsComplete !== undefined){
const _errs37 = errors;
if(typeof data.linkedExpectationsComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/linkedExpectationsComplete",schemaPath:"#/properties/linkedExpectationsComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs37 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.byteLength !== undefined){
const _errs39 = errors;
if(!(validate77(data.byteLength, {instancePath:instancePath+"/byteLength",parentData:data,parentDataProperty:"byteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs39 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sha256 !== undefined){
let data17 = data.sha256;
const _errs40 = errors;
const _errs41 = errors;
let valid5 = false;
const _errs42 = errors;
if(errors === _errs42){
if(typeof data17 === "string"){
if(!pattern12.test(data17)){
const err6 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf/0/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""};
if(vErrors === null){
vErrors = [err6];
}
else {
vErrors.push(err6);
}
errors++;
}
}
else {
const err7 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err7];
}
else {
vErrors.push(err7);
}
errors++;
}
}
var _valid3 = _errs42 === errors;
valid5 = valid5 || _valid3;
const _errs44 = errors;
if(data17 !== null){
const err8 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err8];
}
else {
vErrors.push(err8);
}
errors++;
}
var _valid3 = _errs44 === errors;
valid5 = valid5 || _valid3;
if(!valid5){
const err9 = {instancePath:instancePath+"/sha256",schemaPath:"#/properties/sha256/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err9];
}
else {
vErrors.push(err9);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs41;
if(vErrors !== null){
if(_errs41){
vErrors.length = _errs41;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs40 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.ordinal !== undefined){
const _errs46 = errors;
if(!(validate77(data.ordinal, {instancePath:instancePath+"/ordinal",parentData:data,parentDataProperty:"ordinal",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs46 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.record !== undefined){
const _errs47 = errors;
if(!(validate83(data.record, {instancePath:instancePath+"/record",parentData:data,parentDataProperty:"record",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs47 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.rawByteLength !== undefined){
const _errs48 = errors;
if(!(validate77(data.rawByteLength, {instancePath:instancePath+"/rawByteLength",parentData:data,parentDataProperty:"rawByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs48 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sourceByteOffset !== undefined){
const _errs49 = errors;
if(!(validate77(data.sourceByteOffset, {instancePath:instancePath+"/sourceByteOffset",parentData:data,parentDataProperty:"sourceByteOffset",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs49 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.nfcByteLength !== undefined){
const _errs50 = errors;
if(!(validate77(data.nfcByteLength, {instancePath:instancePath+"/nfcByteLength",parentData:data,parentDataProperty:"nfcByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs50 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.closed !== undefined){
const _errs51 = errors;
if(typeof data.closed !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/closed",schemaPath:"#/properties/closed/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs51 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.nfcAvailable !== undefined){
const _errs53 = errors;
if(typeof data.nfcAvailable !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/nfcAvailable",schemaPath:"#/properties/nfcAvailable/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs53 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.valueKind !== undefined){
let data25 = data.valueKind;
const _errs55 = errors;
if(!((data25 === "key") || (data25 === "string"))){
validate52.errors = [{instancePath:instancePath+"/valueKind",schemaPath:"#/properties/valueKind/enum",keyword:"enum",params:{allowedValues: schema19.properties.valueKind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs55 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.kind !== undefined){
let data26 = data.kind;
const _errs56 = errors;
if(!((((((((data26 === "string") || (data26 === "key")) || (data26 === "number")) || (data26 === "true")) || (data26 === "false")) || (data26 === "null")) || (data26 === "array")) || (data26 === "object"))){
validate52.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/enum",keyword:"enum",params:{allowedValues: schema19.properties.kind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs56 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.severity !== undefined){
const _errs57 = errors;
if("error" !== data.severity){
validate52.errors = [{instancePath:instancePath+"/severity",schemaPath:"#/properties/severity/const",keyword:"const",params:{allowedValue: "error"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs57 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.phase !== undefined){
let data28 = data.phase;
const _errs58 = errors;
if(!((((((data28 === "bytes") || (data28 === "syntax")) || (data28 === "lint")) || (data28 === "framing")) || (data28 === "expectation")) || (data28 === "presentation"))){
validate52.errors = [{instancePath:instancePath+"/phase",schemaPath:"#/properties/phase/enum",keyword:"enum",params:{allowedValues: schema19.properties.phase.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs58 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.ruleId !== undefined){
let data29 = data.ruleId;
const _errs59 = errors;
if((typeof data29 !== "string") && (data29 !== null)){
validate52.errors = [{instancePath:instancePath+"/ruleId",schemaPath:"#/properties/ruleId/type",keyword:"type",params:{type: schema19.properties.ruleId.type},message:"must be string,null"}];
return false;
}
var valid0 = _errs59 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.messageId !== undefined){
let data30 = data.messageId;
const _errs61 = errors;
if(errors === _errs61){
if(typeof data30 === "string"){
if(func1(data30) < 1){
validate52.errors = [{instancePath:instancePath+"/messageId",schemaPath:"#/properties/messageId/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/messageId",schemaPath:"#/properties/messageId/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs61 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.arguments !== undefined){
let data31 = data.arguments;
const _errs63 = errors;
if(!(data31 && typeof data31 == "object" && !Array.isArray(data31))){
validate52.errors = [{instancePath:instancePath+"/arguments",schemaPath:"#/properties/arguments/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
var valid0 = _errs63 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.line !== undefined){
const _errs65 = errors;
if(!(validate83(data.line, {instancePath:instancePath+"/line",parentData:data,parentDataProperty:"line",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs65 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.column !== undefined){
const _errs66 = errors;
if(!(validate83(data.column, {instancePath:instancePath+"/column",parentData:data,parentDataProperty:"column",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs66 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.endLine !== undefined){
const _errs67 = errors;
if(!(validate83(data.endLine, {instancePath:instancePath+"/endLine",parentData:data,parentDataProperty:"endLine",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs67 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.endColumn !== undefined){
const _errs68 = errors;
if(!(validate83(data.endColumn, {instancePath:instancePath+"/endColumn",parentData:data,parentDataProperty:"endColumn",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs68 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.parserComplete !== undefined){
const _errs69 = errors;
if(typeof data.parserComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/parserComplete",schemaPath:"#/properties/parserComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs69 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.rulesComplete !== undefined){
const _errs71 = errors;
if(typeof data.rulesComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/rulesComplete",schemaPath:"#/properties/rulesComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs71 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.semanticRulesApplicable !== undefined){
const _errs73 = errors;
if(typeof data.semanticRulesApplicable !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/semanticRulesApplicable",schemaPath:"#/properties/semanticRulesApplicable/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs73 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.presentationSelected !== undefined){
const _errs75 = errors;
if(typeof data.presentationSelected !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/presentationSelected",schemaPath:"#/properties/presentationSelected/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs75 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.presentationChecked !== undefined){
const _errs77 = errors;
if(typeof data.presentationChecked !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/presentationChecked",schemaPath:"#/properties/presentationChecked/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs77 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.diagnosticsComplete !== undefined){
const _errs79 = errors;
if(typeof data.diagnosticsComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/diagnosticsComplete",schemaPath:"#/properties/diagnosticsComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs79 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.qualityPassed !== undefined){
const _errs81 = errors;
if(typeof data.qualityPassed !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/qualityPassed",schemaPath:"#/properties/qualityPassed/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs81 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.contractSatisfied !== undefined){
const _errs83 = errors;
if(typeof data.contractSatisfied !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/contractSatisfied",schemaPath:"#/properties/contractSatisfied/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs83 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.inventoryComplete !== undefined){
const _errs85 = errors;
if(typeof data.inventoryComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/inventoryComplete",schemaPath:"#/properties/inventoryComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs85 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sourceObservationsComplete !== undefined){
const _errs87 = errors;
if(typeof data.sourceObservationsComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/sourceObservationsComplete",schemaPath:"#/properties/sourceObservationsComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs87 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.expectedMatched !== undefined){
let data46 = data.expectedMatched;
const _errs89 = errors;
if((typeof data46 !== "boolean") && (data46 !== null)){
validate52.errors = [{instancePath:instancePath+"/expectedMatched",schemaPath:"#/properties/expectedMatched/type",keyword:"type",params:{type: schema19.properties.expectedMatched.type},message:"must be boolean,null"}];
return false;
}
var valid0 = _errs89 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.domainAdmission !== undefined){
const _errs91 = errors;
if("unassessed" !== data.domainAdmission){
validate52.errors = [{instancePath:instancePath+"/domainAdmission",schemaPath:"#/properties/domainAdmission/const",keyword:"const",params:{allowedValue: "unassessed"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs91 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.domainComplete !== undefined){
const _errs92 = errors;
if(false !== data.domainComplete){
validate52.errors = [{instancePath:instancePath+"/domainComplete",schemaPath:"#/properties/domainComplete/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs92 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.findingCount !== undefined){
const _errs93 = errors;
if(!(validate77(data.findingCount, {instancePath:instancePath+"/findingCount",parentData:data,parentDataProperty:"findingCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs93 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.managedPeakBytes !== undefined){
const _errs94 = errors;
if(!(validate77(data.managedPeakBytes, {instancePath:instancePath+"/managedPeakBytes",parentData:data,parentDataProperty:"managedPeakBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs94 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.spillTransitionCount !== undefined){
const _errs95 = errors;
if(!(validate77(data.spillTransitionCount, {instancePath:instancePath+"/spillTransitionCount",parentData:data,parentDataProperty:"spillTransitionCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs95 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.scratchPeakBytes !== undefined){
const _errs96 = errors;
if(!(validate77(data.scratchPeakBytes, {instancePath:instancePath+"/scratchPeakBytes",parentData:data,parentDataProperty:"scratchPeakBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs96 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.inventoryMemberCount !== undefined){
const _errs97 = errors;
if(!(validate77(data.inventoryMemberCount, {instancePath:instancePath+"/inventoryMemberCount",parentData:data,parentDataProperty:"inventoryMemberCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs97 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.recordCount !== undefined){
let data54 = data.recordCount;
const _errs98 = errors;
const _errs99 = errors;
let valid6 = false;
const _errs100 = errors;
if(!(validate77(data54, {instancePath:instancePath+"/recordCount",parentData:data,parentDataProperty:"recordCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var _valid4 = _errs100 === errors;
valid6 = valid6 || _valid4;
const _errs101 = errors;
if(data54 !== null){
const err10 = {instancePath:instancePath+"/recordCount",schemaPath:"#/properties/recordCount/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err10];
}
else {
vErrors.push(err10);
}
errors++;
}
var _valid4 = _errs101 === errors;
valid6 = valid6 || _valid4;
if(!valid6){
const err11 = {instancePath:instancePath+"/recordCount",schemaPath:"#/properties/recordCount/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err11];
}
else {
vErrors.push(err11);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs99;
if(vErrors !== null){
if(_errs99){
vErrors.length = _errs99;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs98 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sourceSha256 !== undefined){
let data55 = data.sourceSha256;
const _errs103 = errors;
if(errors === _errs103){
if(typeof data55 === "string"){
if(!pattern12.test(data55)){
validate52.errors = [{instancePath:instancePath+"/sourceSha256",schemaPath:"#/properties/sourceSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/sourceSha256",schemaPath:"#/properties/sourceSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs103 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.diagnosticSha256 !== undefined){
let data56 = data.diagnosticSha256;
const _errs105 = errors;
if(errors === _errs105){
if(typeof data56 === "string"){
if(!pattern12.test(data56)){
validate52.errors = [{instancePath:instancePath+"/diagnosticSha256",schemaPath:"#/properties/diagnosticSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/diagnosticSha256",schemaPath:"#/properties/diagnosticSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs105 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.coreSourceInputsSha256 !== undefined){
let data57 = data.coreSourceInputsSha256;
const _errs107 = errors;
if(errors === _errs107){
if(typeof data57 === "string"){
if(!pattern12.test(data57)){
validate52.errors = [{instancePath:instancePath+"/coreSourceInputsSha256",schemaPath:"#/properties/coreSourceInputsSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/coreSourceInputsSha256",schemaPath:"#/properties/coreSourceInputsSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs107 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.linkage !== undefined){
let data58 = data.linkage;
const _errs109 = errors;
if(errors === _errs109){
if(data58 && typeof data58 == "object" && !Array.isArray(data58)){
let missing2;
if((((data58.containerSource === undefined) && (missing2 = "containerSource")) || ((data58.value === undefined) && (missing2 = "value"))) || ((data58.encoding === undefined) && (missing2 = "encoding"))){
validate52.errors = [{instancePath:instancePath+"/linkage",schemaPath:"#/properties/linkage/required",keyword:"required",params:{missingProperty: missing2},message:"must have required property '"+missing2+"'"}];
return false;
}
else {
const _errs111 = errors;
for(const key2 in data58){
if(!(((key2 === "containerSource") || (key2 === "value")) || (key2 === "encoding"))){
validate52.errors = [{instancePath:instancePath+"/linkage",schemaPath:"#/properties/linkage/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key2},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs111 === errors){
if(data58.containerSource !== undefined){
const _errs112 = errors;
if(!(validate53(data58.containerSource, {instancePath:instancePath+"/linkage/containerSource",parentData:data58,parentDataProperty:"containerSource",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate53.errors : vErrors.concat(validate53.errors);
errors = vErrors.length;
}
var valid7 = _errs112 === errors;
}
else {
var valid7 = true;
}
if(valid7){
if(data58.value !== undefined){
const _errs113 = errors;
if(!(validate80(data58.value, {instancePath:instancePath+"/linkage/value",parentData:data58,parentDataProperty:"value",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var valid7 = _errs113 === errors;
}
else {
var valid7 = true;
}
if(valid7){
if(data58.encoding !== undefined){
let data61 = data58.encoding;
const _errs114 = errors;
if(!((data61 === "utf8") || (data61 === "base64"))){
validate52.errors = [{instancePath:instancePath+"/linkage/encoding",schemaPath:"#/properties/linkage/properties/encoding/enum",keyword:"enum",params:{allowedValues: schema19.properties.linkage.properties.encoding.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid7 = _errs114 === errors;
}
else {
var valid7 = true;
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/linkage",schemaPath:"#/properties/linkage/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs109 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.resources !== undefined){
let data62 = data.resources;
const _errs115 = errors;
if(errors === _errs115){
if(data62 && typeof data62 == "object" && !Array.isArray(data62)){
let missing3;
if(((data62.admission === undefined) && (missing3 = "admission")) || ((data62.runtime === undefined) && (missing3 = "runtime"))){
validate52.errors = [{instancePath:instancePath+"/resources",schemaPath:"#/properties/resources/required",keyword:"required",params:{missingProperty: missing3},message:"must have required property '"+missing3+"'"}];
return false;
}
else {
const _errs117 = errors;
for(const key3 in data62){
if(!((key3 === "admission") || (key3 === "runtime"))){
validate52.errors = [{instancePath:instancePath+"/resources",schemaPath:"#/properties/resources/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key3},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs117 === errors){
if(data62.admission !== undefined){
let data63 = data62.admission;
const _errs118 = errors;
if(errors === _errs118){
if(data63 && typeof data63 == "object" && !Array.isArray(data63)){
let missing4;
if(((((((((((((((((data63.maxPhysicalAndNativeSources === undefined) && (missing4 = "maxPhysicalAndNativeSources")) || ((data63.maxSourceBytes === undefined) && (missing4 = "maxSourceBytes"))) || ((data63.maxTotalSourceBytes === undefined) && (missing4 = "maxTotalSourceBytes"))) || ((data63.maxNativeLogicalAndTransformedSources === undefined) && (missing4 = "maxNativeLogicalAndTransformedSources"))) || ((data63.maxRecords === undefined) && (missing4 = "maxRecords"))) || ((data63.maxDiagnostics === undefined) && (missing4 = "maxDiagnostics"))) || ((data63.maxPolicyBytes === undefined) && (missing4 = "maxPolicyBytes"))) || ((data63.maxGitOutputBytes === undefined) && (missing4 = "maxGitOutputBytes"))) || ((data63.maxToolOutputBytes === undefined) && (missing4 = "maxToolOutputBytes"))) || ((data63.maxToolTimeMs === undefined) && (missing4 = "maxToolTimeMs"))) || ((data63.maxGitTimeMs === undefined) && (missing4 = "maxGitTimeMs"))) || ((data63.maxRequestIdCodePoints === undefined) && (missing4 = "maxRequestIdCodePoints"))) || ((data63.maxRequestBytes === undefined) && (missing4 = "maxRequestBytes"))) || ((data63.maxRequestPathCodePoints === undefined) && (missing4 = "maxRequestPathCodePoints"))) || ((data63.maxHumanPathCodePoints === undefined) && (missing4 = "maxHumanPathCodePoints"))) || ((data63.maxHumanPointerCodePoints === undefined) && (missing4 = "maxHumanPointerCodePoints"))){
validate52.errors = [{instancePath:instancePath+"/resources/admission",schemaPath:"#/properties/resources/properties/admission/required",keyword:"required",params:{missingProperty: missing4},message:"must have required property '"+missing4+"'"}];
return false;
}
else {
const _errs120 = errors;
for(const key4 in data63){
if(!(func3.call(schema19.properties.resources.properties.admission.properties, key4))){
validate52.errors = [{instancePath:instancePath+"/resources/admission",schemaPath:"#/properties/resources/properties/admission/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key4},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs120 === errors){
if(data63.maxPhysicalAndNativeSources !== undefined){
let data64 = data63.maxPhysicalAndNativeSources;
const _errs121 = errors;
const _errs122 = errors;
let valid10 = false;
const _errs123 = errors;
if(!(validate83(data64, {instancePath:instancePath+"/resources/admission/maxPhysicalAndNativeSources",parentData:data63,parentDataProperty:"maxPhysicalAndNativeSources",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid5 = _errs123 === errors;
valid10 = valid10 || _valid5;
const _errs124 = errors;
if(data64 !== null){
const err12 = {instancePath:instancePath+"/resources/admission/maxPhysicalAndNativeSources",schemaPath:"#/properties/resources/properties/admission/properties/maxPhysicalAndNativeSources/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err12];
}
else {
vErrors.push(err12);
}
errors++;
}
var _valid5 = _errs124 === errors;
valid10 = valid10 || _valid5;
if(!valid10){
const err13 = {instancePath:instancePath+"/resources/admission/maxPhysicalAndNativeSources",schemaPath:"#/properties/resources/properties/admission/properties/maxPhysicalAndNativeSources/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err13];
}
else {
vErrors.push(err13);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs122;
if(vErrors !== null){
if(_errs122){
vErrors.length = _errs122;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs121 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxSourceBytes !== undefined){
let data65 = data63.maxSourceBytes;
const _errs126 = errors;
const _errs127 = errors;
let valid11 = false;
const _errs128 = errors;
if(!(validate83(data65, {instancePath:instancePath+"/resources/admission/maxSourceBytes",parentData:data63,parentDataProperty:"maxSourceBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid6 = _errs128 === errors;
valid11 = valid11 || _valid6;
const _errs129 = errors;
if(data65 !== null){
const err14 = {instancePath:instancePath+"/resources/admission/maxSourceBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxSourceBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err14];
}
else {
vErrors.push(err14);
}
errors++;
}
var _valid6 = _errs129 === errors;
valid11 = valid11 || _valid6;
if(!valid11){
const err15 = {instancePath:instancePath+"/resources/admission/maxSourceBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxSourceBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err15];
}
else {
vErrors.push(err15);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs127;
if(vErrors !== null){
if(_errs127){
vErrors.length = _errs127;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs126 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxTotalSourceBytes !== undefined){
let data66 = data63.maxTotalSourceBytes;
const _errs131 = errors;
const _errs132 = errors;
let valid12 = false;
const _errs133 = errors;
if(!(validate83(data66, {instancePath:instancePath+"/resources/admission/maxTotalSourceBytes",parentData:data63,parentDataProperty:"maxTotalSourceBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid7 = _errs133 === errors;
valid12 = valid12 || _valid7;
const _errs134 = errors;
if(data66 !== null){
const err16 = {instancePath:instancePath+"/resources/admission/maxTotalSourceBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxTotalSourceBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err16];
}
else {
vErrors.push(err16);
}
errors++;
}
var _valid7 = _errs134 === errors;
valid12 = valid12 || _valid7;
if(!valid12){
const err17 = {instancePath:instancePath+"/resources/admission/maxTotalSourceBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxTotalSourceBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err17];
}
else {
vErrors.push(err17);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs132;
if(vErrors !== null){
if(_errs132){
vErrors.length = _errs132;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs131 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxNativeLogicalAndTransformedSources !== undefined){
let data67 = data63.maxNativeLogicalAndTransformedSources;
const _errs136 = errors;
const _errs137 = errors;
let valid13 = false;
const _errs138 = errors;
if(!(validate83(data67, {instancePath:instancePath+"/resources/admission/maxNativeLogicalAndTransformedSources",parentData:data63,parentDataProperty:"maxNativeLogicalAndTransformedSources",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid8 = _errs138 === errors;
valid13 = valid13 || _valid8;
const _errs139 = errors;
if(data67 !== null){
const err18 = {instancePath:instancePath+"/resources/admission/maxNativeLogicalAndTransformedSources",schemaPath:"#/properties/resources/properties/admission/properties/maxNativeLogicalAndTransformedSources/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err18];
}
else {
vErrors.push(err18);
}
errors++;
}
var _valid8 = _errs139 === errors;
valid13 = valid13 || _valid8;
if(!valid13){
const err19 = {instancePath:instancePath+"/resources/admission/maxNativeLogicalAndTransformedSources",schemaPath:"#/properties/resources/properties/admission/properties/maxNativeLogicalAndTransformedSources/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err19];
}
else {
vErrors.push(err19);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs137;
if(vErrors !== null){
if(_errs137){
vErrors.length = _errs137;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs136 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxRecords !== undefined){
let data68 = data63.maxRecords;
const _errs141 = errors;
const _errs142 = errors;
let valid14 = false;
const _errs143 = errors;
if(!(validate83(data68, {instancePath:instancePath+"/resources/admission/maxRecords",parentData:data63,parentDataProperty:"maxRecords",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid9 = _errs143 === errors;
valid14 = valid14 || _valid9;
const _errs144 = errors;
if(data68 !== null){
const err20 = {instancePath:instancePath+"/resources/admission/maxRecords",schemaPath:"#/properties/resources/properties/admission/properties/maxRecords/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err20];
}
else {
vErrors.push(err20);
}
errors++;
}
var _valid9 = _errs144 === errors;
valid14 = valid14 || _valid9;
if(!valid14){
const err21 = {instancePath:instancePath+"/resources/admission/maxRecords",schemaPath:"#/properties/resources/properties/admission/properties/maxRecords/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err21];
}
else {
vErrors.push(err21);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs142;
if(vErrors !== null){
if(_errs142){
vErrors.length = _errs142;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs141 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxDiagnostics !== undefined){
let data69 = data63.maxDiagnostics;
const _errs146 = errors;
const _errs147 = errors;
let valid15 = false;
const _errs148 = errors;
if(!(validate83(data69, {instancePath:instancePath+"/resources/admission/maxDiagnostics",parentData:data63,parentDataProperty:"maxDiagnostics",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid10 = _errs148 === errors;
valid15 = valid15 || _valid10;
const _errs149 = errors;
if(data69 !== null){
const err22 = {instancePath:instancePath+"/resources/admission/maxDiagnostics",schemaPath:"#/properties/resources/properties/admission/properties/maxDiagnostics/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err22];
}
else {
vErrors.push(err22);
}
errors++;
}
var _valid10 = _errs149 === errors;
valid15 = valid15 || _valid10;
if(!valid15){
const err23 = {instancePath:instancePath+"/resources/admission/maxDiagnostics",schemaPath:"#/properties/resources/properties/admission/properties/maxDiagnostics/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err23];
}
else {
vErrors.push(err23);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs147;
if(vErrors !== null){
if(_errs147){
vErrors.length = _errs147;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs146 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxPolicyBytes !== undefined){
let data70 = data63.maxPolicyBytes;
const _errs151 = errors;
const _errs152 = errors;
let valid16 = false;
const _errs153 = errors;
if(!(validate83(data70, {instancePath:instancePath+"/resources/admission/maxPolicyBytes",parentData:data63,parentDataProperty:"maxPolicyBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid11 = _errs153 === errors;
valid16 = valid16 || _valid11;
const _errs154 = errors;
if(data70 !== null){
const err24 = {instancePath:instancePath+"/resources/admission/maxPolicyBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxPolicyBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err24];
}
else {
vErrors.push(err24);
}
errors++;
}
var _valid11 = _errs154 === errors;
valid16 = valid16 || _valid11;
if(!valid16){
const err25 = {instancePath:instancePath+"/resources/admission/maxPolicyBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxPolicyBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err25];
}
else {
vErrors.push(err25);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs152;
if(vErrors !== null){
if(_errs152){
vErrors.length = _errs152;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs151 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxGitOutputBytes !== undefined){
let data71 = data63.maxGitOutputBytes;
const _errs156 = errors;
const _errs157 = errors;
let valid17 = false;
const _errs158 = errors;
if(!(validate83(data71, {instancePath:instancePath+"/resources/admission/maxGitOutputBytes",parentData:data63,parentDataProperty:"maxGitOutputBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid12 = _errs158 === errors;
valid17 = valid17 || _valid12;
const _errs159 = errors;
if(data71 !== null){
const err26 = {instancePath:instancePath+"/resources/admission/maxGitOutputBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxGitOutputBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err26];
}
else {
vErrors.push(err26);
}
errors++;
}
var _valid12 = _errs159 === errors;
valid17 = valid17 || _valid12;
if(!valid17){
const err27 = {instancePath:instancePath+"/resources/admission/maxGitOutputBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxGitOutputBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err27];
}
else {
vErrors.push(err27);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs157;
if(vErrors !== null){
if(_errs157){
vErrors.length = _errs157;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs156 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxToolOutputBytes !== undefined){
let data72 = data63.maxToolOutputBytes;
const _errs161 = errors;
const _errs162 = errors;
let valid18 = false;
const _errs163 = errors;
if(!(validate83(data72, {instancePath:instancePath+"/resources/admission/maxToolOutputBytes",parentData:data63,parentDataProperty:"maxToolOutputBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid13 = _errs163 === errors;
valid18 = valid18 || _valid13;
const _errs164 = errors;
if(data72 !== null){
const err28 = {instancePath:instancePath+"/resources/admission/maxToolOutputBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxToolOutputBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err28];
}
else {
vErrors.push(err28);
}
errors++;
}
var _valid13 = _errs164 === errors;
valid18 = valid18 || _valid13;
if(!valid18){
const err29 = {instancePath:instancePath+"/resources/admission/maxToolOutputBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxToolOutputBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err29];
}
else {
vErrors.push(err29);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs162;
if(vErrors !== null){
if(_errs162){
vErrors.length = _errs162;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs161 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxToolTimeMs !== undefined){
let data73 = data63.maxToolTimeMs;
const _errs166 = errors;
const _errs167 = errors;
let valid19 = false;
const _errs168 = errors;
if(!(validate83(data73, {instancePath:instancePath+"/resources/admission/maxToolTimeMs",parentData:data63,parentDataProperty:"maxToolTimeMs",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid14 = _errs168 === errors;
valid19 = valid19 || _valid14;
const _errs169 = errors;
if(data73 !== null){
const err30 = {instancePath:instancePath+"/resources/admission/maxToolTimeMs",schemaPath:"#/properties/resources/properties/admission/properties/maxToolTimeMs/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err30];
}
else {
vErrors.push(err30);
}
errors++;
}
var _valid14 = _errs169 === errors;
valid19 = valid19 || _valid14;
if(!valid19){
const err31 = {instancePath:instancePath+"/resources/admission/maxToolTimeMs",schemaPath:"#/properties/resources/properties/admission/properties/maxToolTimeMs/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err31];
}
else {
vErrors.push(err31);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs167;
if(vErrors !== null){
if(_errs167){
vErrors.length = _errs167;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs166 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxGitTimeMs !== undefined){
let data74 = data63.maxGitTimeMs;
const _errs171 = errors;
const _errs172 = errors;
let valid20 = false;
const _errs173 = errors;
if(!(validate83(data74, {instancePath:instancePath+"/resources/admission/maxGitTimeMs",parentData:data63,parentDataProperty:"maxGitTimeMs",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid15 = _errs173 === errors;
valid20 = valid20 || _valid15;
const _errs174 = errors;
if(data74 !== null){
const err32 = {instancePath:instancePath+"/resources/admission/maxGitTimeMs",schemaPath:"#/properties/resources/properties/admission/properties/maxGitTimeMs/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err32];
}
else {
vErrors.push(err32);
}
errors++;
}
var _valid15 = _errs174 === errors;
valid20 = valid20 || _valid15;
if(!valid20){
const err33 = {instancePath:instancePath+"/resources/admission/maxGitTimeMs",schemaPath:"#/properties/resources/properties/admission/properties/maxGitTimeMs/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err33];
}
else {
vErrors.push(err33);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs172;
if(vErrors !== null){
if(_errs172){
vErrors.length = _errs172;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs171 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxRequestIdCodePoints !== undefined){
let data75 = data63.maxRequestIdCodePoints;
const _errs176 = errors;
const _errs177 = errors;
let valid21 = false;
const _errs178 = errors;
if(!(validate83(data75, {instancePath:instancePath+"/resources/admission/maxRequestIdCodePoints",parentData:data63,parentDataProperty:"maxRequestIdCodePoints",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid16 = _errs178 === errors;
valid21 = valid21 || _valid16;
const _errs179 = errors;
if(data75 !== null){
const err34 = {instancePath:instancePath+"/resources/admission/maxRequestIdCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxRequestIdCodePoints/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err34];
}
else {
vErrors.push(err34);
}
errors++;
}
var _valid16 = _errs179 === errors;
valid21 = valid21 || _valid16;
if(!valid21){
const err35 = {instancePath:instancePath+"/resources/admission/maxRequestIdCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxRequestIdCodePoints/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err35];
}
else {
vErrors.push(err35);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs177;
if(vErrors !== null){
if(_errs177){
vErrors.length = _errs177;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs176 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxRequestBytes !== undefined){
let data76 = data63.maxRequestBytes;
const _errs181 = errors;
const _errs182 = errors;
let valid22 = false;
const _errs183 = errors;
if(!(validate83(data76, {instancePath:instancePath+"/resources/admission/maxRequestBytes",parentData:data63,parentDataProperty:"maxRequestBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid17 = _errs183 === errors;
valid22 = valid22 || _valid17;
const _errs184 = errors;
if(data76 !== null){
const err36 = {instancePath:instancePath+"/resources/admission/maxRequestBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxRequestBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err36];
}
else {
vErrors.push(err36);
}
errors++;
}
var _valid17 = _errs184 === errors;
valid22 = valid22 || _valid17;
if(!valid22){
const err37 = {instancePath:instancePath+"/resources/admission/maxRequestBytes",schemaPath:"#/properties/resources/properties/admission/properties/maxRequestBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err37];
}
else {
vErrors.push(err37);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs182;
if(vErrors !== null){
if(_errs182){
vErrors.length = _errs182;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs181 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxRequestPathCodePoints !== undefined){
let data77 = data63.maxRequestPathCodePoints;
const _errs186 = errors;
const _errs187 = errors;
let valid23 = false;
const _errs188 = errors;
if(!(validate83(data77, {instancePath:instancePath+"/resources/admission/maxRequestPathCodePoints",parentData:data63,parentDataProperty:"maxRequestPathCodePoints",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid18 = _errs188 === errors;
valid23 = valid23 || _valid18;
const _errs189 = errors;
if(data77 !== null){
const err38 = {instancePath:instancePath+"/resources/admission/maxRequestPathCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxRequestPathCodePoints/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err38];
}
else {
vErrors.push(err38);
}
errors++;
}
var _valid18 = _errs189 === errors;
valid23 = valid23 || _valid18;
if(!valid23){
const err39 = {instancePath:instancePath+"/resources/admission/maxRequestPathCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxRequestPathCodePoints/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err39];
}
else {
vErrors.push(err39);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs187;
if(vErrors !== null){
if(_errs187){
vErrors.length = _errs187;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs186 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxHumanPathCodePoints !== undefined){
let data78 = data63.maxHumanPathCodePoints;
const _errs191 = errors;
const _errs192 = errors;
let valid24 = false;
const _errs193 = errors;
if(!(validate83(data78, {instancePath:instancePath+"/resources/admission/maxHumanPathCodePoints",parentData:data63,parentDataProperty:"maxHumanPathCodePoints",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid19 = _errs193 === errors;
valid24 = valid24 || _valid19;
const _errs194 = errors;
if(data78 !== null){
const err40 = {instancePath:instancePath+"/resources/admission/maxHumanPathCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxHumanPathCodePoints/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err40];
}
else {
vErrors.push(err40);
}
errors++;
}
var _valid19 = _errs194 === errors;
valid24 = valid24 || _valid19;
if(!valid24){
const err41 = {instancePath:instancePath+"/resources/admission/maxHumanPathCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxHumanPathCodePoints/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err41];
}
else {
vErrors.push(err41);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs192;
if(vErrors !== null){
if(_errs192){
vErrors.length = _errs192;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs191 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data63.maxHumanPointerCodePoints !== undefined){
let data79 = data63.maxHumanPointerCodePoints;
const _errs196 = errors;
const _errs197 = errors;
let valid25 = false;
const _errs198 = errors;
if(!(validate83(data79, {instancePath:instancePath+"/resources/admission/maxHumanPointerCodePoints",parentData:data63,parentDataProperty:"maxHumanPointerCodePoints",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid20 = _errs198 === errors;
valid25 = valid25 || _valid20;
const _errs199 = errors;
if(data79 !== null){
const err42 = {instancePath:instancePath+"/resources/admission/maxHumanPointerCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxHumanPointerCodePoints/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err42];
}
else {
vErrors.push(err42);
}
errors++;
}
var _valid20 = _errs199 === errors;
valid25 = valid25 || _valid20;
if(!valid25){
const err43 = {instancePath:instancePath+"/resources/admission/maxHumanPointerCodePoints",schemaPath:"#/properties/resources/properties/admission/properties/maxHumanPointerCodePoints/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err43];
}
else {
vErrors.push(err43);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs197;
if(vErrors !== null){
if(_errs197){
vErrors.length = _errs197;
}
else {
vErrors = null;
}
}
}
var valid9 = _errs196 === errors;
}
else {
var valid9 = true;
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/resources/admission",schemaPath:"#/properties/resources/properties/admission/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid8 = _errs118 === errors;
}
else {
var valid8 = true;
}
if(valid8){
if(data62.runtime !== undefined){
let data80 = data62.runtime;
const _errs201 = errors;
if(errors === _errs201){
if(data80 && typeof data80 == "object" && !Array.isArray(data80)){
let missing5;
if((((((data80.maxManagedMemoryBytes === undefined) && (missing5 = "maxManagedMemoryBytes")) || ((data80.maxTemporaryBytes === undefined) && (missing5 = "maxTemporaryBytes"))) || ((data80.maxNestingDepth === undefined) && (missing5 = "maxNestingDepth"))) || ((data80.maxCheckTimeMs === undefined) && (missing5 = "maxCheckTimeMs"))) || ((data80.terminationGraceMs === undefined) && (missing5 = "terminationGraceMs"))){
validate52.errors = [{instancePath:instancePath+"/resources/runtime",schemaPath:"#/properties/resources/properties/runtime/required",keyword:"required",params:{missingProperty: missing5},message:"must have required property '"+missing5+"'"}];
return false;
}
else {
const _errs203 = errors;
for(const key5 in data80){
if(!(((((key5 === "maxManagedMemoryBytes") || (key5 === "maxTemporaryBytes")) || (key5 === "maxNestingDepth")) || (key5 === "maxCheckTimeMs")) || (key5 === "terminationGraceMs"))){
validate52.errors = [{instancePath:instancePath+"/resources/runtime",schemaPath:"#/properties/resources/properties/runtime/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key5},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs203 === errors){
if(data80.maxManagedMemoryBytes !== undefined){
let data81 = data80.maxManagedMemoryBytes;
const _errs204 = errors;
const _errs205 = errors;
let valid27 = false;
const _errs206 = errors;
if(!(validate83(data81, {instancePath:instancePath+"/resources/runtime/maxManagedMemoryBytes",parentData:data80,parentDataProperty:"maxManagedMemoryBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid21 = _errs206 === errors;
valid27 = valid27 || _valid21;
const _errs207 = errors;
if(data81 !== null){
const err44 = {instancePath:instancePath+"/resources/runtime/maxManagedMemoryBytes",schemaPath:"#/properties/resources/properties/runtime/properties/maxManagedMemoryBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err44];
}
else {
vErrors.push(err44);
}
errors++;
}
var _valid21 = _errs207 === errors;
valid27 = valid27 || _valid21;
if(!valid27){
const err45 = {instancePath:instancePath+"/resources/runtime/maxManagedMemoryBytes",schemaPath:"#/properties/resources/properties/runtime/properties/maxManagedMemoryBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err45];
}
else {
vErrors.push(err45);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs205;
if(vErrors !== null){
if(_errs205){
vErrors.length = _errs205;
}
else {
vErrors = null;
}
}
}
var valid26 = _errs204 === errors;
}
else {
var valid26 = true;
}
if(valid26){
if(data80.maxTemporaryBytes !== undefined){
let data82 = data80.maxTemporaryBytes;
const _errs209 = errors;
const _errs210 = errors;
let valid28 = false;
const _errs211 = errors;
if(!(validate83(data82, {instancePath:instancePath+"/resources/runtime/maxTemporaryBytes",parentData:data80,parentDataProperty:"maxTemporaryBytes",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid22 = _errs211 === errors;
valid28 = valid28 || _valid22;
const _errs212 = errors;
if(data82 !== null){
const err46 = {instancePath:instancePath+"/resources/runtime/maxTemporaryBytes",schemaPath:"#/properties/resources/properties/runtime/properties/maxTemporaryBytes/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err46];
}
else {
vErrors.push(err46);
}
errors++;
}
var _valid22 = _errs212 === errors;
valid28 = valid28 || _valid22;
if(!valid28){
const err47 = {instancePath:instancePath+"/resources/runtime/maxTemporaryBytes",schemaPath:"#/properties/resources/properties/runtime/properties/maxTemporaryBytes/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err47];
}
else {
vErrors.push(err47);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs210;
if(vErrors !== null){
if(_errs210){
vErrors.length = _errs210;
}
else {
vErrors = null;
}
}
}
var valid26 = _errs209 === errors;
}
else {
var valid26 = true;
}
if(valid26){
if(data80.maxNestingDepth !== undefined){
let data83 = data80.maxNestingDepth;
const _errs214 = errors;
const _errs215 = errors;
let valid29 = false;
const _errs216 = errors;
if(!(validate83(data83, {instancePath:instancePath+"/resources/runtime/maxNestingDepth",parentData:data80,parentDataProperty:"maxNestingDepth",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid23 = _errs216 === errors;
valid29 = valid29 || _valid23;
const _errs217 = errors;
if(data83 !== null){
const err48 = {instancePath:instancePath+"/resources/runtime/maxNestingDepth",schemaPath:"#/properties/resources/properties/runtime/properties/maxNestingDepth/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err48];
}
else {
vErrors.push(err48);
}
errors++;
}
var _valid23 = _errs217 === errors;
valid29 = valid29 || _valid23;
if(!valid29){
const err49 = {instancePath:instancePath+"/resources/runtime/maxNestingDepth",schemaPath:"#/properties/resources/properties/runtime/properties/maxNestingDepth/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err49];
}
else {
vErrors.push(err49);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs215;
if(vErrors !== null){
if(_errs215){
vErrors.length = _errs215;
}
else {
vErrors = null;
}
}
}
var valid26 = _errs214 === errors;
}
else {
var valid26 = true;
}
if(valid26){
if(data80.maxCheckTimeMs !== undefined){
let data84 = data80.maxCheckTimeMs;
const _errs219 = errors;
const _errs220 = errors;
let valid30 = false;
const _errs221 = errors;
if(!(validate83(data84, {instancePath:instancePath+"/resources/runtime/maxCheckTimeMs",parentData:data80,parentDataProperty:"maxCheckTimeMs",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid24 = _errs221 === errors;
valid30 = valid30 || _valid24;
const _errs222 = errors;
if(data84 !== null){
const err50 = {instancePath:instancePath+"/resources/runtime/maxCheckTimeMs",schemaPath:"#/properties/resources/properties/runtime/properties/maxCheckTimeMs/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err50];
}
else {
vErrors.push(err50);
}
errors++;
}
var _valid24 = _errs222 === errors;
valid30 = valid30 || _valid24;
if(!valid30){
const err51 = {instancePath:instancePath+"/resources/runtime/maxCheckTimeMs",schemaPath:"#/properties/resources/properties/runtime/properties/maxCheckTimeMs/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err51];
}
else {
vErrors.push(err51);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs220;
if(vErrors !== null){
if(_errs220){
vErrors.length = _errs220;
}
else {
vErrors = null;
}
}
}
var valid26 = _errs219 === errors;
}
else {
var valid26 = true;
}
if(valid26){
if(data80.terminationGraceMs !== undefined){
let data85 = data80.terminationGraceMs;
const _errs224 = errors;
const _errs225 = errors;
let valid31 = false;
const _errs226 = errors;
if(!(validate83(data85, {instancePath:instancePath+"/resources/runtime/terminationGraceMs",parentData:data80,parentDataProperty:"terminationGraceMs",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var _valid25 = _errs226 === errors;
valid31 = valid31 || _valid25;
const _errs227 = errors;
if(data85 !== null){
const err52 = {instancePath:instancePath+"/resources/runtime/terminationGraceMs",schemaPath:"#/properties/resources/properties/runtime/properties/terminationGraceMs/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err52];
}
else {
vErrors.push(err52);
}
errors++;
}
var _valid25 = _errs227 === errors;
valid31 = valid31 || _valid25;
if(!valid31){
const err53 = {instancePath:instancePath+"/resources/runtime/terminationGraceMs",schemaPath:"#/properties/resources/properties/runtime/properties/terminationGraceMs/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err53];
}
else {
vErrors.push(err53);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs225;
if(vErrors !== null){
if(_errs225){
vErrors.length = _errs225;
}
else {
vErrors = null;
}
}
}
var valid26 = _errs224 === errors;
}
else {
var valid26 = true;
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/resources/runtime",schemaPath:"#/properties/resources/properties/runtime/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid8 = _errs201 === errors;
}
else {
var valid8 = true;
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/resources",schemaPath:"#/properties/resources/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs115 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.code !== undefined){
let data86 = data.code;
const _errs229 = errors;
if(errors === _errs229){
if(typeof data86 === "string"){
if(func1(data86) > 256){
validate52.errors = [{instancePath:instancePath+"/code",schemaPath:"#/properties/code/maxLength",keyword:"maxLength",params:{limit: 256},message:"must NOT have more than 256 characters"}];
return false;
}
else {
if(func1(data86) < 1){
validate52.errors = [{instancePath:instancePath+"/code",schemaPath:"#/properties/code/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/code",schemaPath:"#/properties/code/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs229 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.message !== undefined){
let data87 = data.message;
const _errs231 = errors;
if(errors === _errs231){
if(typeof data87 === "string"){
if(func1(data87) < 1){
validate52.errors = [{instancePath:instancePath+"/message",schemaPath:"#/properties/message/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/message",schemaPath:"#/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs231 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.truncated !== undefined){
const _errs233 = errors;
if(typeof data.truncated !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/truncated",schemaPath:"#/properties/truncated/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs233 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.complete !== undefined){
const _errs235 = errors;
if(typeof data.complete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/complete",schemaPath:"#/properties/complete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs235 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.operation !== undefined){
let data90 = data.operation;
const _errs237 = errors;
if(!((((data90 === "check") || (data90 === "qualify-git")) || (data90 === "format")) || (data90 === "normalize"))){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs237 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.selectedPathCount !== undefined){
const _errs238 = errors;
if(!(validate77(data.selectedPathCount, {instancePath:instancePath+"/selectedPathCount",parentData:data,parentDataProperty:"selectedPathCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs238 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.changedPathCount !== undefined){
const _errs239 = errors;
if(!(validate77(data.changedPathCount, {instancePath:instancePath+"/changedPathCount",parentData:data,parentDataProperty:"changedPathCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs239 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.preflightComplete !== undefined){
const _errs240 = errors;
if(typeof data.preflightComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/preflightComplete",schemaPath:"#/properties/preflightComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs240 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.writesComplete !== undefined){
const _errs242 = errors;
if(typeof data.writesComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/writesComplete",schemaPath:"#/properties/writesComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs242 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.uncertainPath !== undefined){
let data95 = data.uncertainPath;
const _errs244 = errors;
const _errs245 = errors;
let valid32 = false;
const _errs246 = errors;
if(errors === _errs246){
if(typeof data95 === "string"){
if(func1(data95) < 1){
const err54 = {instancePath:instancePath+"/uncertainPath",schemaPath:"#/properties/uncertainPath/anyOf/0/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"};
if(vErrors === null){
vErrors = [err54];
}
else {
vErrors.push(err54);
}
errors++;
}
}
else {
const err55 = {instancePath:instancePath+"/uncertainPath",schemaPath:"#/properties/uncertainPath/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err55];
}
else {
vErrors.push(err55);
}
errors++;
}
}
var _valid26 = _errs246 === errors;
valid32 = valid32 || _valid26;
const _errs248 = errors;
if(data95 !== null){
const err56 = {instancePath:instancePath+"/uncertainPath",schemaPath:"#/properties/uncertainPath/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err56];
}
else {
vErrors.push(err56);
}
errors++;
}
var _valid26 = _errs248 === errors;
valid32 = valid32 || _valid26;
if(!valid32){
const err57 = {instancePath:instancePath+"/uncertainPath",schemaPath:"#/properties/uncertainPath/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err57];
}
else {
vErrors.push(err57);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs245;
if(vErrors !== null){
if(_errs245){
vErrors.length = _errs245;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs244 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.writtenPathCount !== undefined){
const _errs250 = errors;
if(!(validate77(data.writtenPathCount, {instancePath:instancePath+"/writtenPathCount",parentData:data,parentDataProperty:"writtenPathCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs250 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.configurationOrigin !== undefined){
let data97 = data.configurationOrigin;
const _errs251 = errors;
const _errs252 = errors;
let valid33 = false;
let passing0 = null;
const _errs253 = errors;
if(errors === _errs253){
if(data97 && typeof data97 == "object" && !Array.isArray(data97)){
let missing6;
if(((data97.kind === undefined) && (missing6 = "kind")) || ((data97.path === undefined) && (missing6 = "path"))){
const err58 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/0/required",keyword:"required",params:{missingProperty: missing6},message:"must have required property '"+missing6+"'"};
if(vErrors === null){
vErrors = [err58];
}
else {
vErrors.push(err58);
}
errors++;
}
else {
const _errs255 = errors;
for(const key6 in data97){
if(!((key6 === "kind") || (key6 === "path"))){
const err59 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/0/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key6},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err59];
}
else {
vErrors.push(err59);
}
errors++;
break;
}
}
if(_errs255 === errors){
if(data97.kind !== undefined){
const _errs256 = errors;
if("repository-file" !== data97.kind){
const err60 = {instancePath:instancePath+"/configurationOrigin/kind",schemaPath:"#/properties/configurationOrigin/oneOf/0/properties/kind/const",keyword:"const",params:{allowedValue: "repository-file"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err60];
}
else {
vErrors.push(err60);
}
errors++;
}
var valid34 = _errs256 === errors;
}
else {
var valid34 = true;
}
if(valid34){
if(data97.path !== undefined){
const _errs257 = errors;
if(".json-quality.json" !== data97.path){
const err61 = {instancePath:instancePath+"/configurationOrigin/path",schemaPath:"#/properties/configurationOrigin/oneOf/0/properties/path/const",keyword:"const",params:{allowedValue: ".json-quality.json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err61];
}
else {
vErrors.push(err61);
}
errors++;
}
var valid34 = _errs257 === errors;
}
else {
var valid34 = true;
}
}
}
}
}
else {
const err62 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/0/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err62];
}
else {
vErrors.push(err62);
}
errors++;
}
}
var _valid27 = _errs253 === errors;
if(_valid27){
valid33 = true;
passing0 = 0;
var props3 = true;
}
const _errs258 = errors;
if(errors === _errs258){
if(data97 && typeof data97 == "object" && !Array.isArray(data97)){
let missing7;
if(((data97.kind === undefined) && (missing7 = "kind")) || ((data97.path === undefined) && (missing7 = "path"))){
const err63 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/1/required",keyword:"required",params:{missingProperty: missing7},message:"must have required property '"+missing7+"'"};
if(vErrors === null){
vErrors = [err63];
}
else {
vErrors.push(err63);
}
errors++;
}
else {
const _errs260 = errors;
for(const key7 in data97){
if(!((key7 === "kind") || (key7 === "path"))){
const err64 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/1/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key7},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err64];
}
else {
vErrors.push(err64);
}
errors++;
break;
}
}
if(_errs260 === errors){
if(data97.kind !== undefined){
const _errs261 = errors;
if("repository-absence" !== data97.kind){
const err65 = {instancePath:instancePath+"/configurationOrigin/kind",schemaPath:"#/properties/configurationOrigin/oneOf/1/properties/kind/const",keyword:"const",params:{allowedValue: "repository-absence"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err65];
}
else {
vErrors.push(err65);
}
errors++;
}
var valid35 = _errs261 === errors;
}
else {
var valid35 = true;
}
if(valid35){
if(data97.path !== undefined){
const _errs262 = errors;
if(".json-quality.json" !== data97.path){
const err66 = {instancePath:instancePath+"/configurationOrigin/path",schemaPath:"#/properties/configurationOrigin/oneOf/1/properties/path/const",keyword:"const",params:{allowedValue: ".json-quality.json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err66];
}
else {
vErrors.push(err66);
}
errors++;
}
var valid35 = _errs262 === errors;
}
else {
var valid35 = true;
}
}
}
}
}
else {
const err67 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/1/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err67];
}
else {
vErrors.push(err67);
}
errors++;
}
}
var _valid27 = _errs258 === errors;
if(_valid27 && valid33){
valid33 = false;
passing0 = [passing0, 1];
}
else {
if(_valid27){
valid33 = true;
passing0 = 1;
if(props3 !== true){
props3 = true;
}
}
const _errs263 = errors;
if(errors === _errs263){
if(data97 && typeof data97 == "object" && !Array.isArray(data97)){
let missing8;
if(((((data97.kind === undefined) && (missing8 = "kind")) || ((data97.path === undefined) && (missing8 = "path"))) || ((data97.commitId === undefined) && (missing8 = "commitId"))) || ((data97.blobId === undefined) && (missing8 = "blobId"))){
const err68 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/2/required",keyword:"required",params:{missingProperty: missing8},message:"must have required property '"+missing8+"'"};
if(vErrors === null){
vErrors = [err68];
}
else {
vErrors.push(err68);
}
errors++;
}
else {
const _errs265 = errors;
for(const key8 in data97){
if(!((((key8 === "kind") || (key8 === "path")) || (key8 === "commitId")) || (key8 === "blobId"))){
const err69 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/2/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key8},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err69];
}
else {
vErrors.push(err69);
}
errors++;
break;
}
}
if(_errs265 === errors){
if(data97.kind !== undefined){
const _errs266 = errors;
if("git-blob" !== data97.kind){
const err70 = {instancePath:instancePath+"/configurationOrigin/kind",schemaPath:"#/properties/configurationOrigin/oneOf/2/properties/kind/const",keyword:"const",params:{allowedValue: "git-blob"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err70];
}
else {
vErrors.push(err70);
}
errors++;
}
var valid36 = _errs266 === errors;
}
else {
var valid36 = true;
}
if(valid36){
if(data97.path !== undefined){
const _errs267 = errors;
if(".json-quality.json" !== data97.path){
const err71 = {instancePath:instancePath+"/configurationOrigin/path",schemaPath:"#/properties/configurationOrigin/oneOf/2/properties/path/const",keyword:"const",params:{allowedValue: ".json-quality.json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err71];
}
else {
vErrors.push(err71);
}
errors++;
}
var valid36 = _errs267 === errors;
}
else {
var valid36 = true;
}
if(valid36){
if(data97.commitId !== undefined){
let data104 = data97.commitId;
const _errs268 = errors;
if(errors === _errs268){
if(typeof data104 === "string"){
if(!pattern3.test(data104)){
const err72 = {instancePath:instancePath+"/configurationOrigin/commitId",schemaPath:"#/properties/configurationOrigin/oneOf/2/properties/commitId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{40}$"},message:"must match pattern \""+"^[a-f0-9]{40}$"+"\""};
if(vErrors === null){
vErrors = [err72];
}
else {
vErrors.push(err72);
}
errors++;
}
}
else {
const err73 = {instancePath:instancePath+"/configurationOrigin/commitId",schemaPath:"#/properties/configurationOrigin/oneOf/2/properties/commitId/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err73];
}
else {
vErrors.push(err73);
}
errors++;
}
}
var valid36 = _errs268 === errors;
}
else {
var valid36 = true;
}
if(valid36){
if(data97.blobId !== undefined){
let data105 = data97.blobId;
const _errs270 = errors;
if(errors === _errs270){
if(typeof data105 === "string"){
if(!pattern3.test(data105)){
const err74 = {instancePath:instancePath+"/configurationOrigin/blobId",schemaPath:"#/properties/configurationOrigin/oneOf/2/properties/blobId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{40}$"},message:"must match pattern \""+"^[a-f0-9]{40}$"+"\""};
if(vErrors === null){
vErrors = [err74];
}
else {
vErrors.push(err74);
}
errors++;
}
}
else {
const err75 = {instancePath:instancePath+"/configurationOrigin/blobId",schemaPath:"#/properties/configurationOrigin/oneOf/2/properties/blobId/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err75];
}
else {
vErrors.push(err75);
}
errors++;
}
}
var valid36 = _errs270 === errors;
}
else {
var valid36 = true;
}
}
}
}
}
}
}
else {
const err76 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/2/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err76];
}
else {
vErrors.push(err76);
}
errors++;
}
}
var _valid27 = _errs263 === errors;
if(_valid27 && valid33){
valid33 = false;
passing0 = [passing0, 2];
}
else {
if(_valid27){
valid33 = true;
passing0 = 2;
if(props3 !== true){
props3 = true;
}
}
const _errs272 = errors;
if(errors === _errs272){
if(data97 && typeof data97 == "object" && !Array.isArray(data97)){
let missing9;
if((((data97.kind === undefined) && (missing9 = "kind")) || ((data97.path === undefined) && (missing9 = "path"))) || ((data97.commitId === undefined) && (missing9 = "commitId"))){
const err77 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/3/required",keyword:"required",params:{missingProperty: missing9},message:"must have required property '"+missing9+"'"};
if(vErrors === null){
vErrors = [err77];
}
else {
vErrors.push(err77);
}
errors++;
}
else {
const _errs274 = errors;
for(const key9 in data97){
if(!(((key9 === "kind") || (key9 === "path")) || (key9 === "commitId"))){
const err78 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/3/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key9},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err78];
}
else {
vErrors.push(err78);
}
errors++;
break;
}
}
if(_errs274 === errors){
if(data97.kind !== undefined){
const _errs275 = errors;
if("git-absence" !== data97.kind){
const err79 = {instancePath:instancePath+"/configurationOrigin/kind",schemaPath:"#/properties/configurationOrigin/oneOf/3/properties/kind/const",keyword:"const",params:{allowedValue: "git-absence"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err79];
}
else {
vErrors.push(err79);
}
errors++;
}
var valid37 = _errs275 === errors;
}
else {
var valid37 = true;
}
if(valid37){
if(data97.path !== undefined){
const _errs276 = errors;
if(".json-quality.json" !== data97.path){
const err80 = {instancePath:instancePath+"/configurationOrigin/path",schemaPath:"#/properties/configurationOrigin/oneOf/3/properties/path/const",keyword:"const",params:{allowedValue: ".json-quality.json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err80];
}
else {
vErrors.push(err80);
}
errors++;
}
var valid37 = _errs276 === errors;
}
else {
var valid37 = true;
}
if(valid37){
if(data97.commitId !== undefined){
let data108 = data97.commitId;
const _errs277 = errors;
if(errors === _errs277){
if(typeof data108 === "string"){
if(!pattern3.test(data108)){
const err81 = {instancePath:instancePath+"/configurationOrigin/commitId",schemaPath:"#/properties/configurationOrigin/oneOf/3/properties/commitId/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{40}$"},message:"must match pattern \""+"^[a-f0-9]{40}$"+"\""};
if(vErrors === null){
vErrors = [err81];
}
else {
vErrors.push(err81);
}
errors++;
}
}
else {
const err82 = {instancePath:instancePath+"/configurationOrigin/commitId",schemaPath:"#/properties/configurationOrigin/oneOf/3/properties/commitId/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err82];
}
else {
vErrors.push(err82);
}
errors++;
}
}
var valid37 = _errs277 === errors;
}
else {
var valid37 = true;
}
}
}
}
}
}
else {
const err83 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf/3/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err83];
}
else {
vErrors.push(err83);
}
errors++;
}
}
var _valid27 = _errs272 === errors;
if(_valid27 && valid33){
valid33 = false;
passing0 = [passing0, 3];
}
else {
if(_valid27){
valid33 = true;
passing0 = 3;
if(props3 !== true){
props3 = true;
}
}
}
}
}
if(!valid33){
const err84 = {instancePath:instancePath+"/configurationOrigin",schemaPath:"#/properties/configurationOrigin/oneOf",keyword:"oneOf",params:{passingSchemas: passing0},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err84];
}
else {
vErrors.push(err84);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs252;
if(vErrors !== null){
if(_errs252){
vErrors.length = _errs252;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs251 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.defaultPolicySha256 !== undefined){
let data109 = data.defaultPolicySha256;
const _errs279 = errors;
if(errors === _errs279){
if(typeof data109 === "string"){
if(!pattern12.test(data109)){
validate52.errors = [{instancePath:instancePath+"/defaultPolicySha256",schemaPath:"#/properties/defaultPolicySha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/defaultPolicySha256",schemaPath:"#/properties/defaultPolicySha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs279 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.policyResolverInputsSha256 !== undefined){
let data110 = data.policyResolverInputsSha256;
const _errs281 = errors;
if(errors === _errs281){
if(typeof data110 === "string"){
if(!pattern12.test(data110)){
validate52.errors = [{instancePath:instancePath+"/policyResolverInputsSha256",schemaPath:"#/properties/policyResolverInputsSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/policyResolverInputsSha256",schemaPath:"#/properties/policyResolverInputsSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs281 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.configurationBytesSha256 !== undefined){
let data111 = data.configurationBytesSha256;
const _errs283 = errors;
if(errors === _errs283){
if(typeof data111 === "string"){
if(!pattern12.test(data111)){
validate52.errors = [{instancePath:instancePath+"/configurationBytesSha256",schemaPath:"#/properties/configurationBytesSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/configurationBytesSha256",schemaPath:"#/properties/configurationBytesSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs283 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.policyInputsSha256 !== undefined){
let data112 = data.policyInputsSha256;
const _errs285 = errors;
if(errors === _errs285){
if(typeof data112 === "string"){
if(!pattern12.test(data112)){
validate52.errors = [{instancePath:instancePath+"/policyInputsSha256",schemaPath:"#/properties/policyInputsSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/policyInputsSha256",schemaPath:"#/properties/policyInputsSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs285 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.configurationByteLength !== undefined){
const _errs287 = errors;
if(!(validate77(data.configurationByteLength, {instancePath:instancePath+"/configurationByteLength",parentData:data,parentDataProperty:"configurationByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs287 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.formatEligible !== undefined){
const _errs288 = errors;
if(typeof data.formatEligible !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/formatEligible",schemaPath:"#/properties/formatEligible/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs288 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.normalizeEligible !== undefined){
const _errs290 = errors;
if(typeof data.normalizeEligible !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/normalizeEligible",schemaPath:"#/properties/normalizeEligible/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs290 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.containerValue !== undefined){
const _errs292 = errors;
if(!(validate80(data.containerValue, {instancePath:instancePath+"/containerValue",parentData:data,parentDataProperty:"containerValue",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var valid0 = _errs292 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.priorValue !== undefined){
const _errs293 = errors;
if(!(validate80(data.priorValue, {instancePath:instancePath+"/priorValue",parentData:data,parentDataProperty:"priorValue",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate80.errors : vErrors.concat(validate80.errors);
errors = vErrors.length;
}
var valid0 = _errs293 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.priorLine !== undefined){
const _errs294 = errors;
if(!(validate83(data.priorLine, {instancePath:instancePath+"/priorLine",parentData:data,parentDataProperty:"priorLine",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs294 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.priorColumn !== undefined){
const _errs295 = errors;
if(!(validate83(data.priorColumn, {instancePath:instancePath+"/priorColumn",parentData:data,parentDataProperty:"priorColumn",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs295 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.priorEndLine !== undefined){
const _errs296 = errors;
if(!(validate83(data.priorEndLine, {instancePath:instancePath+"/priorEndLine",parentData:data,parentDataProperty:"priorEndLine",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs296 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.priorEndColumn !== undefined){
const _errs297 = errors;
if(!(validate83(data.priorEndColumn, {instancePath:instancePath+"/priorEndColumn",parentData:data,parentDataProperty:"priorEndColumn",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs297 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.normalizedSha256 !== undefined){
let data122 = data.normalizedSha256;
const _errs298 = errors;
if(errors === _errs298){
if(typeof data122 === "string"){
if(!pattern12.test(data122)){
validate52.errors = [{instancePath:instancePath+"/normalizedSha256",schemaPath:"#/properties/normalizedSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/normalizedSha256",schemaPath:"#/properties/normalizedSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs298 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.normalizedByteLength !== undefined){
const _errs300 = errors;
if(!(validate77(data.normalizedByteLength, {instancePath:instancePath+"/normalizedByteLength",parentData:data,parentDataProperty:"normalizedByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs300 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sourceByteLength !== undefined){
const _errs301 = errors;
if(!(validate77(data.sourceByteLength, {instancePath:instancePath+"/sourceByteLength",parentData:data,parentDataProperty:"sourceByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs301 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.pointer !== undefined){
let data125 = data.pointer;
const _errs302 = errors;
if(errors === _errs302){
if(typeof data125 === "string"){
if(!pattern11.test(data125)){
validate52.errors = [{instancePath:instancePath+"/pointer",schemaPath:"#/properties/pointer/pattern",keyword:"pattern",params:{pattern: "^(?:/(?:[^~/]|~[01])*)*$"},message:"must match pattern \""+"^(?:/(?:[^~/]|~[01])*)*$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/pointer",schemaPath:"#/properties/pointer/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs302 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.icuVersion !== undefined){
let data126 = data.icuVersion;
const _errs304 = errors;
if(errors === _errs304){
if(typeof data126 === "string"){
if(func1(data126) < 1){
validate52.errors = [{instancePath:instancePath+"/icuVersion",schemaPath:"#/properties/icuVersion/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/icuVersion",schemaPath:"#/properties/icuVersion/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs304 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.unicodeVersion !== undefined){
let data127 = data.unicodeVersion;
const _errs306 = errors;
if(errors === _errs306){
if(typeof data127 === "string"){
if(func1(data127) < 1){
validate52.errors = [{instancePath:instancePath+"/unicodeVersion",schemaPath:"#/properties/unicodeVersion/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/unicodeVersion",schemaPath:"#/properties/unicodeVersion/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs306 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.decodedByteLength !== undefined){
const _errs308 = errors;
if(!(validate77(data.decodedByteLength, {instancePath:instancePath+"/decodedByteLength",parentData:data,parentDataProperty:"decodedByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs308 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.decodedSha256 !== undefined){
let data129 = data.decodedSha256;
const _errs309 = errors;
if(errors === _errs309){
if(typeof data129 === "string"){
if(!pattern12.test(data129)){
validate52.errors = [{instancePath:instancePath+"/decodedSha256",schemaPath:"#/properties/decodedSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/decodedSha256",schemaPath:"#/properties/decodedSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs309 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.operationScope !== undefined){
let data130 = data.operationScope;
const _errs311 = errors;
const _errs313 = errors;
let valid38 = false;
let passing1 = null;
const _errs314 = errors;
if(data130 && typeof data130 == "object" && !Array.isArray(data130)){
if(data130.kind !== undefined){
const _errs315 = errors;
if("repository" !== data130.kind){
const err85 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/properties/operationScope/oneOf/0/properties/kind/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err85];
}
else {
vErrors.push(err85);
}
errors++;
}
var valid39 = _errs315 === errors;
}
else {
var valid39 = true;
}
if(valid39){
if(data130.policy !== undefined){
const _errs316 = errors;
if("repository" !== data130.policy){
const err86 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/properties/operationScope/oneOf/0/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err86];
}
else {
vErrors.push(err86);
}
errors++;
}
var valid39 = _errs316 === errors;
}
else {
var valid39 = true;
}
}
}
var _valid28 = _errs314 === errors;
if(_valid28){
valid38 = true;
passing1 = 0;
var props4 = {};
props4.kind = true;
props4.policy = true;
}
const _errs317 = errors;
if(data130 && typeof data130 == "object" && !Array.isArray(data130)){
if(data130.kind !== undefined){
const _errs318 = errors;
if("selected-files" !== data130.kind){
const err87 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/properties/operationScope/oneOf/1/properties/kind/const",keyword:"const",params:{allowedValue: "selected-files"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err87];
}
else {
vErrors.push(err87);
}
errors++;
}
var valid40 = _errs318 === errors;
}
else {
var valid40 = true;
}
if(valid40){
if(data130.policy !== undefined){
const _errs319 = errors;
if("repository" !== data130.policy){
const err88 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/properties/operationScope/oneOf/1/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err88];
}
else {
vErrors.push(err88);
}
errors++;
}
var valid40 = _errs319 === errors;
}
else {
var valid40 = true;
}
if(valid40){
if(data130.completeRepositoryCheck !== undefined){
const _errs320 = errors;
if(false !== data130.completeRepositoryCheck){
const err89 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/properties/operationScope/oneOf/1/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err89];
}
else {
vErrors.push(err89);
}
errors++;
}
var valid40 = _errs320 === errors;
}
else {
var valid40 = true;
}
}
}
}
var _valid28 = _errs317 === errors;
if(_valid28 && valid38){
valid38 = false;
passing1 = [passing1, 1];
}
else {
if(_valid28){
valid38 = true;
passing1 = 1;
if(props4 !== true){
props4 = props4 || {};
props4.kind = true;
props4.policy = true;
props4.completeRepositoryCheck = true;
}
}
const _errs321 = errors;
if(data130 && typeof data130 == "object" && !Array.isArray(data130)){
if(data130.kind !== undefined){
const _errs322 = errors;
if("stdin" !== data130.kind){
const err90 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/properties/operationScope/oneOf/2/properties/kind/const",keyword:"const",params:{allowedValue: "stdin"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err90];
}
else {
vErrors.push(err90);
}
errors++;
}
var valid41 = _errs322 === errors;
}
else {
var valid41 = true;
}
if(valid41){
if(data130.policy !== undefined){
let data137 = data130.policy;
const _errs323 = errors;
if(!((data137 === "repository") || (data137 === "explicit-contract"))){
const err91 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/properties/operationScope/oneOf/2/properties/policy/enum",keyword:"enum",params:{allowedValues: schema19.properties.operationScope.oneOf[2].properties.policy.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err91];
}
else {
vErrors.push(err91);
}
errors++;
}
var valid41 = _errs323 === errors;
}
else {
var valid41 = true;
}
if(valid41){
if(data130.completeRepositoryCheck !== undefined){
const _errs324 = errors;
if(false !== data130.completeRepositoryCheck){
const err92 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/properties/operationScope/oneOf/2/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err92];
}
else {
vErrors.push(err92);
}
errors++;
}
var valid41 = _errs324 === errors;
}
else {
var valid41 = true;
}
}
}
}
var _valid28 = _errs321 === errors;
if(_valid28 && valid38){
valid38 = false;
passing1 = [passing1, 2];
}
else {
if(_valid28){
valid38 = true;
passing1 = 2;
if(props4 !== true){
props4 = props4 || {};
props4.kind = true;
props4.policy = true;
props4.completeRepositoryCheck = true;
}
}
const _errs325 = errors;
if(data130 && typeof data130 == "object" && !Array.isArray(data130)){
if(data130.kind !== undefined){
const _errs326 = errors;
if("immutable-git-json" !== data130.kind){
const err93 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/properties/operationScope/oneOf/3/properties/kind/const",keyword:"const",params:{allowedValue: "immutable-git-json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err93];
}
else {
vErrors.push(err93);
}
errors++;
}
var valid42 = _errs326 === errors;
}
else {
var valid42 = true;
}
if(valid42){
if(data130.policy !== undefined){
const _errs327 = errors;
if("trusted-git" !== data130.policy){
const err94 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/properties/operationScope/oneOf/3/properties/policy/const",keyword:"const",params:{allowedValue: "trusted-git"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err94];
}
else {
vErrors.push(err94);
}
errors++;
}
var valid42 = _errs327 === errors;
}
else {
var valid42 = true;
}
if(valid42){
if(data130.completeRepositoryCheck !== undefined){
const _errs328 = errors;
if(false !== data130.completeRepositoryCheck){
const err95 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/properties/operationScope/oneOf/3/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err95];
}
else {
vErrors.push(err95);
}
errors++;
}
var valid42 = _errs328 === errors;
}
else {
var valid42 = true;
}
}
}
}
var _valid28 = _errs325 === errors;
if(_valid28 && valid38){
valid38 = false;
passing1 = [passing1, 3];
}
else {
if(_valid28){
valid38 = true;
passing1 = 3;
if(props4 !== true){
props4 = props4 || {};
props4.kind = true;
props4.policy = true;
props4.completeRepositoryCheck = true;
}
}
}
}
}
if(!valid38){
const err96 = {instancePath:instancePath+"/operationScope",schemaPath:"#/properties/operationScope/oneOf",keyword:"oneOf",params:{passingSchemas: passing1},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err96];
}
else {
vErrors.push(err96);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs313;
if(vErrors !== null){
if(_errs313){
vErrors.length = _errs313;
}
else {
vErrors = null;
}
}
}
if(errors === _errs311){
if(data130 && typeof data130 == "object" && !Array.isArray(data130)){
let missing10;
if((((data130.kind === undefined) && (missing10 = "kind")) || ((data130.policy === undefined) && (missing10 = "policy"))) || ((data130.completeRepositoryCheck === undefined) && (missing10 = "completeRepositoryCheck"))){
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/properties/operationScope/required",keyword:"required",params:{missingProperty: missing10},message:"must have required property '"+missing10+"'"}];
return false;
}
else {
const _errs329 = errors;
for(const key10 in data130){
if(!(((key10 === "kind") || (key10 === "policy")) || (key10 === "completeRepositoryCheck"))){
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/properties/operationScope/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key10},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs329 === errors){
if(data130.kind !== undefined){
let data142 = data130.kind;
const _errs330 = errors;
if(!((((data142 === "repository") || (data142 === "selected-files")) || (data142 === "stdin")) || (data142 === "immutable-git-json"))){
validate52.errors = [{instancePath:instancePath+"/operationScope/kind",schemaPath:"#/properties/operationScope/properties/kind/enum",keyword:"enum",params:{allowedValues: schema19.properties.operationScope.properties.kind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid43 = _errs330 === errors;
}
else {
var valid43 = true;
}
if(valid43){
if(data130.policy !== undefined){
let data143 = data130.policy;
const _errs331 = errors;
if(!(((data143 === "repository") || (data143 === "explicit-contract")) || (data143 === "trusted-git"))){
validate52.errors = [{instancePath:instancePath+"/operationScope/policy",schemaPath:"#/properties/operationScope/properties/policy/enum",keyword:"enum",params:{allowedValues: schema19.properties.operationScope.properties.policy.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid43 = _errs331 === errors;
}
else {
var valid43 = true;
}
if(valid43){
if(data130.completeRepositoryCheck !== undefined){
const _errs332 = errors;
if(typeof data130.completeRepositoryCheck !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/properties/operationScope/properties/completeRepositoryCheck/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid43 = _errs332 === errors;
}
else {
var valid43 = true;
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/properties/operationScope/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs311 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.root !== undefined){
let data145 = data.root;
const _errs334 = errors;
if(errors === _errs334){
if(typeof data145 === "string"){
if(func1(data145) < 1){
validate52.errors = [{instancePath:instancePath+"/root",schemaPath:"#/properties/root/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/root",schemaPath:"#/properties/root/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs334 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.inputKind !== undefined){
let data146 = data.inputKind;
const _errs336 = errors;
if(!((data146 === "physical") || (data146 === "stdin"))){
validate52.errors = [{instancePath:instancePath+"/inputKind",schemaPath:"#/properties/inputKind/enum",keyword:"enum",params:{allowedValues: schema19.properties.inputKind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs336 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.selectedSourceCount !== undefined){
const _errs337 = errors;
if(!(validate83(data.selectedSourceCount, {instancePath:instancePath+"/selectedSourceCount",parentData:data,parentDataProperty:"selectedSourceCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate83.errors : vErrors.concat(validate83.errors);
errors = vErrors.length;
}
var valid0 = _errs337 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.completedSourceCount !== undefined){
const _errs338 = errors;
if(!(validate77(data.completedSourceCount, {instancePath:instancePath+"/completedSourceCount",parentData:data,parentDataProperty:"completedSourceCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs338 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.policyObservationComplete !== undefined){
const _errs339 = errors;
if(typeof data.policyObservationComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/policyObservationComplete",schemaPath:"#/properties/policyObservationComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs339 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.inputComplete !== undefined){
const _errs341 = errors;
if(typeof data.inputComplete !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/inputComplete",schemaPath:"#/properties/inputComplete/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs341 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.changed !== undefined){
const _errs343 = errors;
if(typeof data.changed !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/changed",schemaPath:"#/properties/changed/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs343 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.candidateSha256 !== undefined){
let data152 = data.candidateSha256;
const _errs345 = errors;
if(errors === _errs345){
if(typeof data152 === "string"){
if(!pattern12.test(data152)){
validate52.errors = [{instancePath:instancePath+"/candidateSha256",schemaPath:"#/properties/candidateSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/candidateSha256",schemaPath:"#/properties/candidateSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs345 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.candidateByteLength !== undefined){
const _errs347 = errors;
if(!(validate77(data.candidateByteLength, {instancePath:instancePath+"/candidateByteLength",parentData:data,parentDataProperty:"candidateByteLength",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs347 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.pattern !== undefined){
let data154 = data.pattern;
const _errs348 = errors;
if(errors === _errs348){
if(typeof data154 === "string"){
if(func1(data154) < 1){
validate52.errors = [{instancePath:instancePath+"/pattern",schemaPath:"#/properties/pattern/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/pattern",schemaPath:"#/properties/pattern/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs348 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.matchedPath !== undefined){
let data155 = data.matchedPath;
const _errs350 = errors;
if(errors === _errs350){
if(typeof data155 === "string"){
if(func1(data155) < 1){
validate52.errors = [{instancePath:instancePath+"/matchedPath",schemaPath:"#/properties/matchedPath/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/matchedPath",schemaPath:"#/properties/matchedPath/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs350 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.tracked !== undefined){
const _errs352 = errors;
if(typeof data.tracked !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/tracked",schemaPath:"#/properties/tracked/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid0 = _errs352 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.excludedSourceCount !== undefined){
const _errs354 = errors;
if(!(validate77(data.excludedSourceCount, {instancePath:instancePath+"/excludedSourceCount",parentData:data,parentDataProperty:"excludedSourceCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs354 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.prunedDirectoryCount !== undefined){
const _errs355 = errors;
if(!(validate77(data.prunedDirectoryCount, {instancePath:instancePath+"/prunedDirectoryCount",parentData:data,parentDataProperty:"prunedDirectoryCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid0 = _errs355 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.selectionBasis !== undefined){
let data159 = data.selectionBasis;
const _errs356 = errors;
if(!((data159 === "named") || (data159 === "all"))){
validate52.errors = [{instancePath:instancePath+"/selectionBasis",schemaPath:"#/properties/selectionBasis/enum",keyword:"enum",params:{allowedValues: schema19.properties.selectionBasis.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs356 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.skippedPathCounts !== undefined){
let data160 = data.skippedPathCounts;
const _errs357 = errors;
if(errors === _errs357){
if(data160 && typeof data160 == "object" && !Array.isArray(data160)){
let missing11;
if((((((data160.protected === undefined) && (missing11 = "protected")) || ((data160.preserved === undefined) && (missing11 = "preserved"))) || ((data160.nonphysical === undefined) && (missing11 = "nonphysical"))) || ((data160.stream === undefined) && (missing11 = "stream"))) || ((data160.ignored === undefined) && (missing11 = "ignored"))){
validate52.errors = [{instancePath:instancePath+"/skippedPathCounts",schemaPath:"#/properties/skippedPathCounts/required",keyword:"required",params:{missingProperty: missing11},message:"must have required property '"+missing11+"'"}];
return false;
}
else {
const _errs359 = errors;
for(const key11 in data160){
if(!(((((key11 === "protected") || (key11 === "preserved")) || (key11 === "nonphysical")) || (key11 === "stream")) || (key11 === "ignored"))){
validate52.errors = [{instancePath:instancePath+"/skippedPathCounts",schemaPath:"#/properties/skippedPathCounts/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key11},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs359 === errors){
if(data160.protected !== undefined){
const _errs360 = errors;
if(!(validate77(data160.protected, {instancePath:instancePath+"/skippedPathCounts/protected",parentData:data160,parentDataProperty:"protected",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid44 = _errs360 === errors;
}
else {
var valid44 = true;
}
if(valid44){
if(data160.preserved !== undefined){
const _errs361 = errors;
if(!(validate77(data160.preserved, {instancePath:instancePath+"/skippedPathCounts/preserved",parentData:data160,parentDataProperty:"preserved",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid44 = _errs361 === errors;
}
else {
var valid44 = true;
}
if(valid44){
if(data160.nonphysical !== undefined){
const _errs362 = errors;
if(!(validate77(data160.nonphysical, {instancePath:instancePath+"/skippedPathCounts/nonphysical",parentData:data160,parentDataProperty:"nonphysical",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid44 = _errs362 === errors;
}
else {
var valid44 = true;
}
if(valid44){
if(data160.stream !== undefined){
const _errs363 = errors;
if(!(validate77(data160.stream, {instancePath:instancePath+"/skippedPathCounts/stream",parentData:data160,parentDataProperty:"stream",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid44 = _errs363 === errors;
}
else {
var valid44 = true;
}
if(valid44){
if(data160.ignored !== undefined){
const _errs364 = errors;
if(!(validate77(data160.ignored, {instancePath:instancePath+"/skippedPathCounts/ignored",parentData:data160,parentDataProperty:"ignored",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid44 = _errs364 === errors;
}
else {
var valid44 = true;
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/skippedPathCounts",schemaPath:"#/properties/skippedPathCounts/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs357 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.stage !== undefined){
let data166 = data.stage;
const _errs365 = errors;
if(!((((((((data166 === "admission") || (data166 === "input")) || (data166 === "check")) || (data166 === "preflight")) || (data166 === "candidate")) || (data166 === "replacement")) || (data166 === "cleanup")) || (data166 === "delivery"))){
validate52.errors = [{instancePath:instancePath+"/stage",schemaPath:"#/properties/stage/enum",keyword:"enum",params:{allowedValues: schema19.properties.stage.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs365 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.candidateKind !== undefined){
let data167 = data.candidateKind;
const _errs366 = errors;
if(!((data167 === "physical") || (data167 === "logical"))){
validate52.errors = [{instancePath:instancePath+"/candidateKind",schemaPath:"#/properties/candidateKind/enum",keyword:"enum",params:{allowedValues: schema19.properties.candidateKind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs366 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.normalizationChangesSha256 !== undefined){
let data168 = data.normalizationChangesSha256;
const _errs367 = errors;
if(errors === _errs367){
if(typeof data168 === "string"){
if(!pattern12.test(data168)){
validate52.errors = [{instancePath:instancePath+"/normalizationChangesSha256",schemaPath:"#/properties/normalizationChangesSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/normalizationChangesSha256",schemaPath:"#/properties/normalizationChangesSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs367 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.checkedPhysicalSha256 !== undefined){
let data169 = data.checkedPhysicalSha256;
const _errs369 = errors;
if(errors === _errs369){
if(typeof data169 === "string"){
if(!pattern12.test(data169)){
validate52.errors = [{instancePath:instancePath+"/checkedPhysicalSha256",schemaPath:"#/properties/checkedPhysicalSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/checkedPhysicalSha256",schemaPath:"#/properties/checkedPhysicalSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs369 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.selectedPhysicalSha256 !== undefined){
let data170 = data.selectedPhysicalSha256;
const _errs371 = errors;
if(errors === _errs371){
if(typeof data170 === "string"){
if(!pattern12.test(data170)){
validate52.errors = [{instancePath:instancePath+"/selectedPhysicalSha256",schemaPath:"#/properties/selectedPhysicalSha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/selectedPhysicalSha256",schemaPath:"#/properties/selectedPhysicalSha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid0 = _errs371 === errors;
}
else {
var valid0 = true;
}
if(valid0){
const tag0 = data.type;
if(typeof tag0 == "string"){
if(tag0 === "source"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing12;
if((data.source === undefined) && (missing12 = "source")){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/0/required",keyword:"required",params:{missingProperty: missing12},message:"must have required property '"+missing12+"'"}];
return false;
}
else {
const _errs374 = errors;
for(const key12 in data){
if(!(func3.call(schema19.oneOf[0].properties, key12))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/0/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key12},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs374 === errors){
if(data.sha256 !== undefined){
let data171 = data.sha256;
const _errs375 = errors;
if(errors === _errs375){
if(typeof data171 === "string"){
if(!pattern12.test(data171)){
validate52.errors = [{instancePath:instancePath+"/sha256",schemaPath:"#/oneOf/0/properties/sha256/pattern",keyword:"pattern",params:{pattern: "^[a-f0-9]{64}$"},message:"must match pattern \""+"^[a-f0-9]{64}$"+"\""}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/sha256",schemaPath:"#/oneOf/0/properties/sha256/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid47 = _errs375 === errors;
}
else {
var valid47 = true;
}
if(valid47){
if(data.type !== undefined){
const _errs377 = errors;
if("source" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/0/properties/type/const",keyword:"const",params:{allowedValue: "source"},message:"must be equal to constant"}];
return false;
}
var valid47 = _errs377 === errors;
}
else {
var valid47 = true;
}
if(valid47){
if(data.operation !== undefined){
const _errs378 = errors;
if("check" !== data.operation){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/0/properties/operation/const",keyword:"const",params:{allowedValue: "check"},message:"must be equal to constant"}];
return false;
}
var valid47 = _errs378 === errors;
}
else {
var valid47 = true;
}
if(valid47){
if(data.inputKind !== undefined){
const _errs379 = errors;
if("physical" !== data.inputKind){
validate52.errors = [{instancePath:instancePath+"/inputKind",schemaPath:"#/oneOf/0/properties/inputKind/const",keyword:"const",params:{allowedValue: "physical"},message:"must be equal to constant"}];
return false;
}
var valid47 = _errs379 === errors;
}
else {
var valid47 = true;
}
}
}
}
}
}
}
}
else if(tag0 === "value"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing13;
if(((((((((((((data.source === undefined) && (missing13 = "source")) || ((data.reference === undefined) && (missing13 = "reference"))) || ((data.parent === undefined) && (missing13 = "parent"))) || ((data.name === undefined) && (missing13 = "name"))) || ((data.ordinal === undefined) && (missing13 = "ordinal"))) || ((data.kind === undefined) && (missing13 = "kind"))) || ((data.byteLength === undefined) && (missing13 = "byteLength"))) || ((data.sha256 === undefined) && (missing13 = "sha256"))) || ((data.closed === undefined) && (missing13 = "closed"))) || ((data.rawByteLength === undefined) && (missing13 = "rawByteLength"))) || ((data.sourceByteOffset === undefined) && (missing13 = "sourceByteOffset"))) || ((data.nfcAvailable === undefined) && (missing13 = "nfcAvailable"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/1/required",keyword:"required",params:{missingProperty: missing13},message:"must have required property '"+missing13+"'"}];
return false;
}
else {
const _errs381 = errors;
for(const key13 in data){
if(!(func3.call(schema19.oneOf[1].properties, key13))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/1/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key13},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs381 === errors){
if(data.type !== undefined){
const _errs382 = errors;
if("value" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/1/properties/type/const",keyword:"const",params:{allowedValue: "value"},message:"must be equal to constant"}];
return false;
}
var valid49 = _errs382 === errors;
}
else {
var valid49 = true;
}
if(valid49){
if(data.operationScope !== undefined){
var valid49 = false;
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/1/properties/operationScope/false schema",keyword:"false schema",params:{},message:"boolean schema is false"}];
return false;
}
else {
var valid49 = true;
}
}
}
}
}
}
else if(tag0 === "finding"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing14;
if((((((((((((data.source === undefined) && (missing14 = "source")) || ((data.value === undefined) && (missing14 = "value"))) || ((data.severity === undefined) && (missing14 = "severity"))) || ((data.phase === undefined) && (missing14 = "phase"))) || ((data.ruleId === undefined) && (missing14 = "ruleId"))) || ((data.messageId === undefined) && (missing14 = "messageId"))) || ((data.arguments === undefined) && (missing14 = "arguments"))) || ((data.line === undefined) && (missing14 = "line"))) || ((data.column === undefined) && (missing14 = "column"))) || ((data.endLine === undefined) && (missing14 = "endLine"))) || ((data.endColumn === undefined) && (missing14 = "endColumn"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/2/required",keyword:"required",params:{missingProperty: missing14},message:"must have required property '"+missing14+"'"}];
return false;
}
else {
const _errs384 = errors;
for(const key14 in data){
if(!(func3.call(schema19.oneOf[2].properties, key14))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/2/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key14},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs384 === errors){
if(data.type !== undefined){
const _errs385 = errors;
if("finding" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/2/properties/type/const",keyword:"const",params:{allowedValue: "finding"},message:"must be equal to constant"}];
return false;
}
var valid51 = _errs385 === errors;
}
else {
var valid51 = true;
}
if(valid51){
if(data.operationScope !== undefined){
var valid51 = false;
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/2/properties/operationScope/false schema",keyword:"false schema",params:{},message:"boolean schema is false"}];
return false;
}
else {
var valid51 = true;
}
}
}
}
}
}
else if(tag0 === "terminal"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing15;
if((((((((((((((((((((data.source === undefined) && (missing15 = "source")) || ((data.parserComplete === undefined) && (missing15 = "parserComplete"))) || ((data.rulesComplete === undefined) && (missing15 = "rulesComplete"))) || ((data.semanticRulesApplicable === undefined) && (missing15 = "semanticRulesApplicable"))) || ((data.presentationSelected === undefined) && (missing15 = "presentationSelected"))) || ((data.presentationChecked === undefined) && (missing15 = "presentationChecked"))) || ((data.diagnosticsComplete === undefined) && (missing15 = "diagnosticsComplete"))) || ((data.domainAdmission === undefined) && (missing15 = "domainAdmission"))) || ((data.qualityPassed === undefined) && (missing15 = "qualityPassed"))) || ((data.expectedMatched === undefined) && (missing15 = "expectedMatched"))) || ((data.contractSatisfied === undefined) && (missing15 = "contractSatisfied"))) || ((data.findingCount === undefined) && (missing15 = "findingCount"))) || ((data.diagnosticSha256 === undefined) && (missing15 = "diagnosticSha256"))) || ((data.sourceSha256 === undefined) && (missing15 = "sourceSha256"))) || ((data.managedPeakBytes === undefined) && (missing15 = "managedPeakBytes"))) || ((data.spillTransitionCount === undefined) && (missing15 = "spillTransitionCount"))) || ((data.scratchPeakBytes === undefined) && (missing15 = "scratchPeakBytes"))) || ((data.formatEligible === undefined) && (missing15 = "formatEligible"))) || ((data.normalizeEligible === undefined) && (missing15 = "normalizeEligible"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/3/required",keyword:"required",params:{missingProperty: missing15},message:"must have required property '"+missing15+"'"}];
return false;
}
else {
const _errs387 = errors;
for(const key15 in data){
if(!(func3.call(schema19.oneOf[3].properties, key15))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/3/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key15},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs387 === errors){
if(data.type !== undefined){
const _errs388 = errors;
if("terminal" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/3/properties/type/const",keyword:"const",params:{allowedValue: "terminal"},message:"must be equal to constant"}];
return false;
}
var valid53 = _errs388 === errors;
}
else {
var valid53 = true;
}
if(valid53){
if(data.operation !== undefined){
const _errs389 = errors;
if("check" !== data.operation){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/3/properties/operation/const",keyword:"const",params:{allowedValue: "check"},message:"must be equal to constant"}];
return false;
}
var valid53 = _errs389 === errors;
}
else {
var valid53 = true;
}
}
}
}
}
}
else if(tag0 === "execution"){
const _errs390 = errors;
const _errs392 = errors;
let valid56 = true;
const _errs393 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.configurationOrigin !== undefined){
let data181 = data.configurationOrigin;
const _errs394 = errors;
if(errors === _errs394){
if(data181 && typeof data181 == "object" && !Array.isArray(data181)){
if(data181.kind !== undefined){
let data182 = data181.kind;
if(!((data182 === "repository-file") || (data182 === "git-blob"))){
const err97 = {};
if(vErrors === null){
vErrors = [err97];
}
else {
vErrors.push(err97);
}
errors++;
}
}
}
else {
const err98 = {};
if(vErrors === null){
vErrors = [err98];
}
else {
vErrors.push(err98);
}
errors++;
}
}
}
}
var _valid29 = _errs393 === errors;
errors = _errs392;
if(vErrors !== null){
if(_errs392){
vErrors.length = _errs392;
}
else {
vErrors = null;
}
}
let ifClause0;
if(_valid29){
const _errs397 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing16;
if(((data.configurationBytesSha256 === undefined) && (missing16 = "configurationBytesSha256")) || ((data.configurationByteLength === undefined) && (missing16 = "configurationByteLength"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/4/allOf/0/then/required",keyword:"required",params:{missingProperty: missing16},message:"must have required property '"+missing16+"'"}];
return false;
}
}
var _valid29 = _errs397 === errors;
valid56 = _valid29;
if(valid56){
var props5 = {};
props5.configurationBytesSha256 = true;
props5.configurationByteLength = true;
props5.configurationOrigin = true;
}
ifClause0 = "then";
}
else {
const _errs398 = errors;
const _errs399 = errors;
const _errs400 = errors;
const _errs401 = errors;
let valid60 = false;
const _errs402 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing17;
if((data.configurationBytesSha256 === undefined) && (missing17 = "configurationBytesSha256")){
const err99 = {};
if(vErrors === null){
vErrors = [err99];
}
else {
vErrors.push(err99);
}
errors++;
}
}
var _valid30 = _errs402 === errors;
valid60 = valid60 || _valid30;
const _errs403 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing18;
if((data.configurationByteLength === undefined) && (missing18 = "configurationByteLength")){
const err100 = {};
if(vErrors === null){
vErrors = [err100];
}
else {
vErrors.push(err100);
}
errors++;
}
}
var _valid30 = _errs403 === errors;
valid60 = valid60 || _valid30;
if(!valid60){
const err101 = {};
if(vErrors === null){
vErrors = [err101];
}
else {
vErrors.push(err101);
}
errors++;
}
else {
errors = _errs401;
if(vErrors !== null){
if(_errs401){
vErrors.length = _errs401;
}
else {
vErrors = null;
}
}
}
var valid59 = _errs400 === errors;
if(valid59){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/4/allOf/0/else/not",keyword:"not",params:{},message:"must NOT be valid"}];
return false;
}
else {
errors = _errs399;
if(vErrors !== null){
if(_errs399){
vErrors.length = _errs399;
}
else {
vErrors = null;
}
}
}
var _valid29 = _errs398 === errors;
valid56 = _valid29;
ifClause0 = "else";
}
if(!valid56){
const err102 = {instancePath,schemaPath:"#/oneOf/4/allOf/0/if",keyword:"if",params:{failingKeyword: ifClause0},message:"must match \""+ifClause0+"\" schema"};
if(vErrors === null){
vErrors = [err102];
}
else {
vErrors.push(err102);
}
errors++;
validate52.errors = vErrors;
return false;
}
if(errors === _errs390){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing19;
if(((((((((data.resources === undefined) && (missing19 = "resources")) || ((data.coreSourceInputsSha256 === undefined) && (missing19 = "coreSourceInputsSha256"))) || ((data.configurationOrigin === undefined) && (missing19 = "configurationOrigin"))) || ((data.defaultPolicySha256 === undefined) && (missing19 = "defaultPolicySha256"))) || ((data.policyResolverInputsSha256 === undefined) && (missing19 = "policyResolverInputsSha256"))) || ((data.policyInputsSha256 === undefined) && (missing19 = "policyInputsSha256"))) || ((data.operationScope === undefined) && (missing19 = "operationScope"))) || ((data.operation === undefined) && (missing19 = "operation"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/4/required",keyword:"required",params:{missingProperty: missing19},message:"must have required property '"+missing19+"'"}];
return false;
}
else {
const _errs404 = errors;
for(const key16 in data){
if(!(func3.call(schema19.oneOf[4].properties, key16))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/4/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key16},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs404 === errors){
if(data.type !== undefined){
if("execution" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/4/properties/type/const",keyword:"const",params:{allowedValue: "execution"},message:"must be equal to constant"}];
return false;
}
}
}
}
}
}
}
else if(tag0 === "execution-terminal"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing20;
if(((((((((((((data.inventoryComplete === undefined) && (missing20 = "inventoryComplete")) || ((data.linkedExpectationsComplete === undefined) && (missing20 = "linkedExpectationsComplete"))) || ((data.sourceObservationsComplete === undefined) && (missing20 = "sourceObservationsComplete"))) || ((data.diagnosticsComplete === undefined) && (missing20 = "diagnosticsComplete"))) || ((data.domainComplete === undefined) && (missing20 = "domainComplete"))) || ((data.inventoryMemberCount === undefined) && (missing20 = "inventoryMemberCount"))) || ((data.qualityPassed === undefined) && (missing20 = "qualityPassed"))) || ((data.contractSatisfied === undefined) && (missing20 = "contractSatisfied"))) || ((data.excludedSourceCount === undefined) && (missing20 = "excludedSourceCount"))) || ((data.prunedDirectoryCount === undefined) && (missing20 = "prunedDirectoryCount"))) || ((data.operationScope === undefined) && (missing20 = "operationScope"))) || ((data.operation === undefined) && (missing20 = "operation"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/5/required",keyword:"required",params:{missingProperty: missing20},message:"must have required property '"+missing20+"'"}];
return false;
}
else {
const _errs407 = errors;
for(const key17 in data){
if(!(func3.call(schema19.oneOf[5].properties, key17))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/5/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key17},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs407 === errors){
if(data.inventoryComplete !== undefined){
const _errs408 = errors;
if(true !== data.inventoryComplete){
validate52.errors = [{instancePath:instancePath+"/inventoryComplete",schemaPath:"#/oneOf/5/properties/inventoryComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid63 = _errs408 === errors;
}
else {
var valid63 = true;
}
if(valid63){
if(data.linkedExpectationsComplete !== undefined){
const _errs409 = errors;
if(true !== data.linkedExpectationsComplete){
validate52.errors = [{instancePath:instancePath+"/linkedExpectationsComplete",schemaPath:"#/oneOf/5/properties/linkedExpectationsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid63 = _errs409 === errors;
}
else {
var valid63 = true;
}
if(valid63){
if(data.sourceObservationsComplete !== undefined){
const _errs410 = errors;
if(true !== data.sourceObservationsComplete){
validate52.errors = [{instancePath:instancePath+"/sourceObservationsComplete",schemaPath:"#/oneOf/5/properties/sourceObservationsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid63 = _errs410 === errors;
}
else {
var valid63 = true;
}
if(valid63){
if(data.diagnosticsComplete !== undefined){
const _errs411 = errors;
if(true !== data.diagnosticsComplete){
validate52.errors = [{instancePath:instancePath+"/diagnosticsComplete",schemaPath:"#/oneOf/5/properties/diagnosticsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid63 = _errs411 === errors;
}
else {
var valid63 = true;
}
if(valid63){
if(data.type !== undefined){
const _errs412 = errors;
if("execution-terminal" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/5/properties/type/const",keyword:"const",params:{allowedValue: "execution-terminal"},message:"must be equal to constant"}];
return false;
}
var valid63 = _errs412 === errors;
}
else {
var valid63 = true;
}
if(valid63){
if(data.excludedSourceCount !== undefined){
const _errs413 = errors;
if(!(validate77(data.excludedSourceCount, {instancePath:instancePath+"/excludedSourceCount",parentData:data,parentDataProperty:"excludedSourceCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid63 = _errs413 === errors;
}
else {
var valid63 = true;
}
if(valid63){
if(data.prunedDirectoryCount !== undefined){
const _errs414 = errors;
if(!(validate77(data.prunedDirectoryCount, {instancePath:instancePath+"/prunedDirectoryCount",parentData:data,parentDataProperty:"prunedDirectoryCount",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate77.errors : vErrors.concat(validate77.errors);
errors = vErrors.length;
}
var valid63 = _errs414 === errors;
}
else {
var valid63 = true;
}
}
}
}
}
}
}
}
}
}
}
else if(tag0 === "failure"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing21;
if((((data.code === undefined) && (missing21 = "code")) || ((data.message === undefined) && (missing21 = "message"))) || ((data.truncated === undefined) && (missing21 = "truncated"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/6/required",keyword:"required",params:{missingProperty: missing21},message:"must have required property '"+missing21+"'"}];
return false;
}
else {
const _errs416 = errors;
for(const key18 in data){
if(!(func3.call(schema19.oneOf[6].properties, key18))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/6/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key18},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs416 === errors){
if(data.type !== undefined){
if("failure" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/6/properties/type/const",keyword:"const",params:{allowedValue: "failure"},message:"must be equal to constant"}];
return false;
}
}
}
}
}
}
else if(tag0 === "write-preflight"){
const _errs418 = errors;
if(errors === _errs418){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing22;
if((((((((((data.schemaVersion === undefined) && (missing22 = "schemaVersion")) || ((data.requestId === undefined) && (missing22 = "requestId"))) || ((data.type === undefined) && (missing22 = "type"))) || ((data.operation === undefined) && (missing22 = "operation"))) || ((data.selectedPathCount === undefined) && (missing22 = "selectedPathCount"))) || ((data.changedPathCount === undefined) && (missing22 = "changedPathCount"))) || ((data.preflightComplete === undefined) && (missing22 = "preflightComplete"))) || ((data.operationScope === undefined) && (missing22 = "operationScope"))) || ((data.selectionBasis === undefined) && (missing22 = "selectionBasis"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/7/required",keyword:"required",params:{missingProperty: missing22},message:"must have required property '"+missing22+"'"}];
return false;
}
else {
const _errs420 = errors;
for(const key19 in data){
if(!(func3.call(schema19.oneOf[7].properties, key19))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/7/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key19},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs420 === errors){
if(data.type !== undefined){
const _errs421 = errors;
if("write-preflight" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/7/properties/type/const",keyword:"const",params:{allowedValue: "write-preflight"},message:"must be equal to constant"}];
return false;
}
var valid67 = _errs421 === errors;
}
else {
var valid67 = true;
}
if(valid67){
if(data.operation !== undefined){
let data193 = data.operation;
const _errs422 = errors;
if(!((data193 === "format") || (data193 === "normalize"))){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/7/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[7].properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid67 = _errs422 === errors;
}
else {
var valid67 = true;
}
if(valid67){
if(data.preflightComplete !== undefined){
const _errs423 = errors;
if(true !== data.preflightComplete){
validate52.errors = [{instancePath:instancePath+"/preflightComplete",schemaPath:"#/oneOf/7/properties/preflightComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid67 = _errs423 === errors;
}
else {
var valid67 = true;
}
}
}
}
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/oneOf/7/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
}
else if(tag0 === "written"){
const _errs424 = errors;
if(errors === _errs424){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing23;
if((((((((data.schemaVersion === undefined) && (missing23 = "schemaVersion")) || ((data.requestId === undefined) && (missing23 = "requestId"))) || ((data.type === undefined) && (missing23 = "type"))) || ((data.operation === undefined) && (missing23 = "operation"))) || ((data.path === undefined) && (missing23 = "path"))) || ((data.byteLength === undefined) && (missing23 = "byteLength"))) || ((data.sha256 === undefined) && (missing23 = "sha256"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/8/required",keyword:"required",params:{missingProperty: missing23},message:"must have required property '"+missing23+"'"}];
return false;
}
else {
const _errs426 = errors;
for(const key20 in data){
if(!((((((((key20 === "schemaVersion") || (key20 === "requestId")) || (key20 === "type")) || (key20 === "operation")) || (key20 === "path")) || (key20 === "byteLength")) || (key20 === "sha256")) || (key20 === "operationScope"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/8/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key20},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs426 === errors){
if(data.type !== undefined){
const _errs427 = errors;
if("written" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/8/properties/type/const",keyword:"const",params:{allowedValue: "written"},message:"must be equal to constant"}];
return false;
}
var valid69 = _errs427 === errors;
}
else {
var valid69 = true;
}
if(valid69){
if(data.operation !== undefined){
let data196 = data.operation;
const _errs428 = errors;
if(!((data196 === "format") || (data196 === "normalize"))){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/8/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[8].properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid69 = _errs428 === errors;
}
else {
var valid69 = true;
}
if(valid69){
if(data.operationScope !== undefined){
var valid69 = false;
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/8/properties/operationScope/false schema",keyword:"false schema",params:{},message:"boolean schema is false"}];
return false;
}
else {
var valid69 = true;
}
}
}
}
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/oneOf/8/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
}
else if(tag0 === "write-terminal"){
const _errs429 = errors;
if(errors === _errs429){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing24;
if((((((((((((((((data.schemaVersion === undefined) && (missing24 = "schemaVersion")) || ((data.requestId === undefined) && (missing24 = "requestId"))) || ((data.type === undefined) && (missing24 = "type"))) || ((data.operation === undefined) && (missing24 = "operation"))) || ((data.selectedPathCount === undefined) && (missing24 = "selectedPathCount"))) || ((data.changedPathCount === undefined) && (missing24 = "changedPathCount"))) || ((data.writtenPathCount === undefined) && (missing24 = "writtenPathCount"))) || ((data.complete === undefined) && (missing24 = "complete"))) || ((data.writesComplete === undefined) && (missing24 = "writesComplete"))) || ((data.preflightComplete === undefined) && (missing24 = "preflightComplete"))) || ((data.sourceObservationsComplete === undefined) && (missing24 = "sourceObservationsComplete"))) || ((data.qualityPassed === undefined) && (missing24 = "qualityPassed"))) || ((data.findingCount === undefined) && (missing24 = "findingCount"))) || ((data.operationScope === undefined) && (missing24 = "operationScope"))) || ((data.selectionBasis === undefined) && (missing24 = "selectionBasis"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/9/required",keyword:"required",params:{missingProperty: missing24},message:"must have required property '"+missing24+"'"}];
return false;
}
else {
const _errs431 = errors;
for(const key21 in data){
if(!(func3.call(schema19.oneOf[9].properties, key21))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/9/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key21},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs431 === errors){
if(data.type !== undefined){
const _errs432 = errors;
if("write-terminal" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/9/properties/type/const",keyword:"const",params:{allowedValue: "write-terminal"},message:"must be equal to constant"}];
return false;
}
var valid71 = _errs432 === errors;
}
else {
var valid71 = true;
}
if(valid71){
if(data.operation !== undefined){
let data199 = data.operation;
const _errs433 = errors;
if(!((data199 === "format") || (data199 === "normalize"))){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/9/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[9].properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid71 = _errs433 === errors;
}
else {
var valid71 = true;
}
if(valid71){
if(data.complete !== undefined){
const _errs434 = errors;
if(true !== data.complete){
validate52.errors = [{instancePath:instancePath+"/complete",schemaPath:"#/oneOf/9/properties/complete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid71 = _errs434 === errors;
}
else {
var valid71 = true;
}
if(valid71){
if(data.writesComplete !== undefined){
const _errs435 = errors;
if(true !== data.writesComplete){
validate52.errors = [{instancePath:instancePath+"/writesComplete",schemaPath:"#/oneOf/9/properties/writesComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid71 = _errs435 === errors;
}
else {
var valid71 = true;
}
if(valid71){
if(data.preflightComplete !== undefined){
const _errs436 = errors;
if(true !== data.preflightComplete){
validate52.errors = [{instancePath:instancePath+"/preflightComplete",schemaPath:"#/oneOf/9/properties/preflightComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid71 = _errs436 === errors;
}
else {
var valid71 = true;
}
if(valid71){
if(data.sourceObservationsComplete !== undefined){
const _errs437 = errors;
if(true !== data.sourceObservationsComplete){
validate52.errors = [{instancePath:instancePath+"/sourceObservationsComplete",schemaPath:"#/oneOf/9/properties/sourceObservationsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid71 = _errs437 === errors;
}
else {
var valid71 = true;
}
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/oneOf/9/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
}
else if(tag0 === "write-failure"){
const _errs438 = errors;
const _errs440 = errors;
const _errs441 = errors;
let valid74 = true;
const _errs442 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.stage !== undefined){
if("replacement" !== data.stage){
const err103 = {};
if(vErrors === null){
vErrors = [err103];
}
else {
vErrors.push(err103);
}
errors++;
}
}
}
var _valid31 = _errs442 === errors;
errors = _errs441;
if(vErrors !== null){
if(_errs441){
vErrors.length = _errs441;
}
else {
vErrors = null;
}
}
let ifClause1;
if(_valid31){
const _errs444 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.preflightComplete !== undefined){
if(true !== data.preflightComplete){
validate52.errors = [{instancePath:instancePath+"/preflightComplete",schemaPath:"#/oneOf/10/allOf/0/then/properties/preflightComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
}
}
var _valid31 = _errs444 === errors;
valid74 = _valid31;
if(valid74){
var props6 = {};
props6.preflightComplete = true;
props6.stage = true;
}
ifClause1 = "then";
}
else {
const _errs446 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.writtenPathCount !== undefined){
const _errs447 = errors;
if("0" !== data.writtenPathCount){
validate52.errors = [{instancePath:instancePath+"/writtenPathCount",schemaPath:"#/oneOf/10/allOf/0/else/properties/writtenPathCount/const",keyword:"const",params:{allowedValue: "0"},message:"must be equal to constant"}];
return false;
}
var valid77 = _errs447 === errors;
}
else {
var valid77 = true;
}
if(valid77){
if(data.uncertainPath !== undefined){
const _errs448 = errors;
if(data.uncertainPath !== null){
validate52.errors = [{instancePath:instancePath+"/uncertainPath",schemaPath:"#/oneOf/10/allOf/0/else/properties/uncertainPath/type",keyword:"type",params:{type: "null"},message:"must be null"}];
return false;
}
var valid77 = _errs448 === errors;
}
else {
var valid77 = true;
}
}
}
var _valid31 = _errs446 === errors;
valid74 = _valid31;
if(valid74){
if(props6 !== true){
props6 = props6 || {};
props6.writtenPathCount = true;
props6.uncertainPath = true;
}
}
ifClause1 = "else";
}
if(!valid74){
const err104 = {instancePath,schemaPath:"#/oneOf/10/allOf/0/if",keyword:"if",params:{failingKeyword: ifClause1},message:"must match \""+ifClause1+"\" schema"};
if(vErrors === null){
vErrors = [err104];
}
else {
vErrors.push(err104);
}
errors++;
validate52.errors = vErrors;
return false;
}
var valid73 = _errs440 === errors;
if(valid73){
const _errs450 = errors;
const _errs451 = errors;
let valid78 = true;
const _errs452 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.stage !== undefined){
if("preflight" !== data.stage){
const err105 = {};
if(vErrors === null){
vErrors = [err105];
}
else {
vErrors.push(err105);
}
errors++;
}
}
}
var _valid32 = _errs452 === errors;
errors = _errs451;
if(vErrors !== null){
if(_errs451){
vErrors.length = _errs451;
}
else {
vErrors = null;
}
}
if(_valid32){
const _errs454 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.preflightComplete !== undefined){
if(false !== data.preflightComplete){
validate52.errors = [{instancePath:instancePath+"/preflightComplete",schemaPath:"#/oneOf/10/allOf/1/then/properties/preflightComplete/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"}];
return false;
}
}
}
var _valid32 = _errs454 === errors;
valid78 = _valid32;
if(valid78){
var props7 = {};
props7.preflightComplete = true;
props7.stage = true;
}
}
if(!valid78){
const err106 = {instancePath,schemaPath:"#/oneOf/10/allOf/1/if",keyword:"if",params:{failingKeyword: "then"},message:"must match \"then\" schema"};
if(vErrors === null){
vErrors = [err106];
}
else {
vErrors.push(err106);
}
errors++;
validate52.errors = vErrors;
return false;
}
var valid73 = _errs450 === errors;
if(valid73){
if(props6 !== true && props7 !== undefined){
if(props7 === true){
props6 = true;
}
else {
props6 = props6 || {};
Object.assign(props6, props7);
}
}
const _errs456 = errors;
let valid81 = true;
const _errs457 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.code !== undefined){
if(!(validate156(data.code, {instancePath:instancePath+"/code",parentData:data,parentDataProperty:"code",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate156.errors : vErrors.concat(validate156.errors);
errors = vErrors.length;
}
}
}
var _valid33 = _errs457 === errors;
if(props6 !== true){
props6 = props6 || {};
props6.code = true;
}
errors = _errs456;
if(vErrors !== null){
if(_errs456){
vErrors.length = _errs456;
}
else {
vErrors = null;
}
}
if(_valid33){
const _errs459 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.preflightComplete !== undefined){
const _errs460 = errors;
if(false !== data.preflightComplete){
validate52.errors = [{instancePath:instancePath+"/preflightComplete",schemaPath:"#/oneOf/10/then/properties/preflightComplete/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"}];
return false;
}
var valid83 = _errs460 === errors;
}
else {
var valid83 = true;
}
if(valid83){
if(data.writtenPathCount !== undefined){
const _errs461 = errors;
if("0" !== data.writtenPathCount){
validate52.errors = [{instancePath:instancePath+"/writtenPathCount",schemaPath:"#/oneOf/10/then/properties/writtenPathCount/const",keyword:"const",params:{allowedValue: "0"},message:"must be equal to constant"}];
return false;
}
var valid83 = _errs461 === errors;
}
else {
var valid83 = true;
}
if(valid83){
if(data.uncertainPath !== undefined){
const _errs462 = errors;
if(data.uncertainPath !== null){
validate52.errors = [{instancePath:instancePath+"/uncertainPath",schemaPath:"#/oneOf/10/then/properties/uncertainPath/type",keyword:"type",params:{type: "null"},message:"must be null"}];
return false;
}
var valid83 = _errs462 === errors;
}
else {
var valid83 = true;
}
}
}
}
var _valid33 = _errs459 === errors;
valid81 = _valid33;
if(valid81){
if(props6 !== true){
props6 = props6 || {};
props6.preflightComplete = true;
props6.writtenPathCount = true;
props6.uncertainPath = true;
}
}
}
if(!valid81){
const err107 = {instancePath,schemaPath:"#/oneOf/10/if",keyword:"if",params:{failingKeyword: "then"},message:"must match \"then\" schema"};
if(vErrors === null){
vErrors = [err107];
}
else {
vErrors.push(err107);
}
errors++;
validate52.errors = vErrors;
return false;
}
}
}
if(errors === _errs438){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing25;
if((((((((((((((data.schemaVersion === undefined) && (missing25 = "schemaVersion")) || ((data.requestId === undefined) && (missing25 = "requestId"))) || ((data.type === undefined) && (missing25 = "type"))) || ((data.operation === undefined) && (missing25 = "operation"))) || ((data.complete === undefined) && (missing25 = "complete"))) || ((data.preflightComplete === undefined) && (missing25 = "preflightComplete"))) || ((data.writtenPathCount === undefined) && (missing25 = "writtenPathCount"))) || ((data.uncertainPath === undefined) && (missing25 = "uncertainPath"))) || ((data.stage === undefined) && (missing25 = "stage"))) || ((data.message === undefined) && (missing25 = "message"))) || ((data.operationScope === undefined) && (missing25 = "operationScope"))) || ((data.selectionBasis === undefined) && (missing25 = "selectionBasis"))) || ((data.code === undefined) && (missing25 = "code"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/10/required",keyword:"required",params:{missingProperty: missing25},message:"must have required property '"+missing25+"'"}];
return false;
}
else {
const _errs464 = errors;
for(const key22 in data){
if(!(func3.call(schema19.oneOf[10].properties, key22))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/10/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key22},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs464 === errors){
if(data.type !== undefined){
const _errs465 = errors;
if("write-failure" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/10/properties/type/const",keyword:"const",params:{allowedValue: "write-failure"},message:"must be equal to constant"}];
return false;
}
var valid84 = _errs465 === errors;
}
else {
var valid84 = true;
}
if(valid84){
if(data.operation !== undefined){
let data215 = data.operation;
const _errs466 = errors;
if(!((data215 === "format") || (data215 === "normalize"))){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/10/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[10].properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid84 = _errs466 === errors;
}
else {
var valid84 = true;
}
if(valid84){
if(data.complete !== undefined){
const _errs467 = errors;
if(false !== data.complete){
validate52.errors = [{instancePath:instancePath+"/complete",schemaPath:"#/oneOf/10/properties/complete/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"}];
return false;
}
var valid84 = _errs467 === errors;
}
else {
var valid84 = true;
}
if(valid84){
if(data.code !== undefined){
let data217 = data.code;
const _errs468 = errors;
if(!((((((((((data217 === "rewrite-unsafe-source") || (data217 === "rewrite-candidate-not-accepted")) || (data217 === "rewrite-peer-preflight-failed")) || (data217 === "rewrite-failed")) || (data217 === "rewrite-protected")) || (data217 === "rewrite-stale")) || (data217 === "rewrite-capacity")) || (data217 === "rewrite-cancelled")) || (data217 === "rewrite-incomplete")) || (data217 === "rewrite-dependency"))){
validate52.errors = [{instancePath:instancePath+"/code",schemaPath:"#/oneOf/10/properties/code/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[10].properties.code.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid84 = _errs468 === errors;
}
else {
var valid84 = true;
}
if(valid84){
if(data.stage !== undefined){
let data218 = data.stage;
const _errs469 = errors;
if(!(((data218 === "preflight") || (data218 === "candidate")) || (data218 === "replacement"))){
validate52.errors = [{instancePath:instancePath+"/stage",schemaPath:"#/oneOf/10/properties/stage/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[10].properties.stage.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid84 = _errs469 === errors;
}
else {
var valid84 = true;
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/oneOf/10/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
}
else if(tag0 === "nfc-key-collision-risk"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing26;
if(((((((((((((((((data.schemaVersion === undefined) && (missing26 = "schemaVersion")) || ((data.requestId === undefined) && (missing26 = "requestId"))) || ((data.source === undefined) && (missing26 = "source"))) || ((data.containerValue === undefined) && (missing26 = "containerValue"))) || ((data.value === undefined) && (missing26 = "value"))) || ((data.priorValue === undefined) && (missing26 = "priorValue"))) || ((data.line === undefined) && (missing26 = "line"))) || ((data.column === undefined) && (missing26 = "column"))) || ((data.endLine === undefined) && (missing26 = "endLine"))) || ((data.endColumn === undefined) && (missing26 = "endColumn"))) || ((data.priorLine === undefined) && (missing26 = "priorLine"))) || ((data.priorColumn === undefined) && (missing26 = "priorColumn"))) || ((data.priorEndLine === undefined) && (missing26 = "priorEndLine"))) || ((data.priorEndColumn === undefined) && (missing26 = "priorEndColumn"))) || ((data.normalizedSha256 === undefined) && (missing26 = "normalizedSha256"))) || ((data.normalizedByteLength === undefined) && (missing26 = "normalizedByteLength"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/11/required",keyword:"required",params:{missingProperty: missing26},message:"must have required property '"+missing26+"'"}];
return false;
}
else {
const _errs471 = errors;
for(const key23 in data){
if(!(func3.call(schema19.oneOf[11].properties, key23))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/11/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key23},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs471 === errors){
if(data.type !== undefined){
const _errs472 = errors;
if("nfc-key-collision-risk" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/11/properties/type/const",keyword:"const",params:{allowedValue: "nfc-key-collision-risk"},message:"must be equal to constant"}];
return false;
}
var valid86 = _errs472 === errors;
}
else {
var valid86 = true;
}
if(valid86){
if(data.operationScope !== undefined){
var valid86 = false;
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/11/properties/operationScope/false schema",keyword:"false schema",params:{},message:"boolean schema is false"}];
return false;
}
else {
var valid86 = true;
}
}
}
}
}
}
else if(tag0 === "normalization-preview-change"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing27;
if((((((((((((((((((data.schemaVersion === undefined) && (missing27 = "schemaVersion")) || ((data.requestId === undefined) && (missing27 = "requestId"))) || ((data.operation === undefined) && (missing27 = "operation"))) || ((data.path === undefined) && (missing27 = "path"))) || ((data.sourceSha256 === undefined) && (missing27 = "sourceSha256"))) || ((data.sourceByteLength === undefined) && (missing27 = "sourceByteLength"))) || ((data.sourceByteOffset === undefined) && (missing27 = "sourceByteOffset"))) || ((data.rawByteLength === undefined) && (missing27 = "rawByteLength"))) || ((data.pointer === undefined) && (missing27 = "pointer"))) || ((data.valueKind === undefined) && (missing27 = "valueKind"))) || ((data.normalizedSha256 === undefined) && (missing27 = "normalizedSha256"))) || ((data.normalizedByteLength === undefined) && (missing27 = "normalizedByteLength"))) || ((data.coreSourceInputsSha256 === undefined) && (missing27 = "coreSourceInputsSha256"))) || ((data.icuVersion === undefined) && (missing27 = "icuVersion"))) || ((data.unicodeVersion === undefined) && (missing27 = "unicodeVersion"))) || ((data.decodedByteLength === undefined) && (missing27 = "decodedByteLength"))) || ((data.decodedSha256 === undefined) && (missing27 = "decodedSha256"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/12/required",keyword:"required",params:{missingProperty: missing27},message:"must have required property '"+missing27+"'"}];
return false;
}
else {
const _errs474 = errors;
for(const key24 in data){
if(!(func3.call(schema19.oneOf[12].properties, key24))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/12/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key24},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs474 === errors){
if(data.operation !== undefined){
const _errs475 = errors;
if("normalize" !== data.operation){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/12/properties/operation/const",keyword:"const",params:{allowedValue: "normalize"},message:"must be equal to constant"}];
return false;
}
var valid88 = _errs475 === errors;
}
else {
var valid88 = true;
}
if(valid88){
if(data.type !== undefined){
const _errs476 = errors;
if("normalization-preview-change" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/12/properties/type/const",keyword:"const",params:{allowedValue: "normalization-preview-change"},message:"must be equal to constant"}];
return false;
}
var valid88 = _errs476 === errors;
}
else {
var valid88 = true;
}
if(valid88){
if(data.operationScope !== undefined){
var valid88 = false;
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/12/properties/operationScope/false schema",keyword:"false schema",params:{},message:"boolean schema is false"}];
return false;
}
else {
var valid88 = true;
}
}
}
}
}
}
}
else if(tag0 === "normalization-preview-terminal"){
const _errs477 = errors;
const _errs479 = errors;
let valid91 = true;
const _errs480 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.preflightComplete !== undefined){
if(true !== data.preflightComplete){
const err108 = {};
if(vErrors === null){
vErrors = [err108];
}
else {
vErrors.push(err108);
}
errors++;
}
}
}
var _valid34 = _errs480 === errors;
errors = _errs479;
if(vErrors !== null){
if(_errs479){
vErrors.length = _errs479;
}
else {
vErrors = null;
}
}
let ifClause2;
if(_valid34){
const _errs482 = errors;
const _errs483 = errors;
const _errs484 = errors;
const _errs485 = errors;
let valid94 = false;
const _errs486 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing28;
if((data.message === undefined) && (missing28 = "message")){
const err109 = {};
if(vErrors === null){
vErrors = [err109];
}
else {
vErrors.push(err109);
}
errors++;
}
}
var _valid35 = _errs486 === errors;
valid94 = valid94 || _valid35;
const _errs487 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing29;
if((data.code === undefined) && (missing29 = "code")){
const err110 = {};
if(vErrors === null){
vErrors = [err110];
}
else {
vErrors.push(err110);
}
errors++;
}
}
var _valid35 = _errs487 === errors;
valid94 = valid94 || _valid35;
if(!valid94){
const err111 = {};
if(vErrors === null){
vErrors = [err111];
}
else {
vErrors.push(err111);
}
errors++;
}
else {
errors = _errs485;
if(vErrors !== null){
if(_errs485){
vErrors.length = _errs485;
}
else {
vErrors = null;
}
}
}
var valid93 = _errs484 === errors;
if(valid93){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/13/allOf/0/then/not",keyword:"not",params:{},message:"must NOT be valid"}];
return false;
}
else {
errors = _errs483;
if(vErrors !== null){
if(_errs483){
vErrors.length = _errs483;
}
else {
vErrors = null;
}
}
}
if(errors === _errs482){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing30;
if(((((data.selectedPathCount === undefined) && (missing30 = "selectedPathCount")) || ((data.changedPathCount === undefined) && (missing30 = "changedPathCount"))) || ((data.qualityPassed === undefined) && (missing30 = "qualityPassed"))) || ((data.findingCount === undefined) && (missing30 = "findingCount"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/13/allOf/0/then/required",keyword:"required",params:{missingProperty: missing30},message:"must have required property '"+missing30+"'"}];
return false;
}
}
}
var _valid34 = _errs482 === errors;
valid91 = _valid34;
ifClause2 = "then";
}
else {
const _errs488 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing31;
if(((data.code === undefined) && (missing31 = "code")) || ((data.message === undefined) && (missing31 = "message"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/13/allOf/0/else/required",keyword:"required",params:{missingProperty: missing31},message:"must have required property '"+missing31+"'"}];
return false;
}
}
var _valid34 = _errs488 === errors;
valid91 = _valid34;
ifClause2 = "else";
}
if(!valid91){
const err112 = {instancePath,schemaPath:"#/oneOf/13/allOf/0/if",keyword:"if",params:{failingKeyword: ifClause2},message:"must match \""+ifClause2+"\" schema"};
if(vErrors === null){
vErrors = [err112];
}
else {
vErrors.push(err112);
}
errors++;
validate52.errors = vErrors;
return false;
}
if(errors === _errs477){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing32;
if((((((((((((data.schemaVersion === undefined) && (missing32 = "schemaVersion")) || ((data.requestId === undefined) && (missing32 = "requestId"))) || ((data.operation === undefined) && (missing32 = "operation"))) || ((data.complete === undefined) && (missing32 = "complete"))) || ((data.preflightComplete === undefined) && (missing32 = "preflightComplete"))) || ((data.sourceObservationsComplete === undefined) && (missing32 = "sourceObservationsComplete"))) || ((data.coreSourceInputsSha256 === undefined) && (missing32 = "coreSourceInputsSha256"))) || ((data.icuVersion === undefined) && (missing32 = "icuVersion"))) || ((data.unicodeVersion === undefined) && (missing32 = "unicodeVersion"))) || ((data.operationScope === undefined) && (missing32 = "operationScope"))) || ((data.selectionBasis === undefined) && (missing32 = "selectionBasis"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/13/required",keyword:"required",params:{missingProperty: missing32},message:"must have required property '"+missing32+"'"}];
return false;
}
else {
const _errs489 = errors;
for(const key25 in data){
if(!(func3.call(schema19.oneOf[13].properties, key25))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/13/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key25},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs489 === errors){
if(data.operation !== undefined){
const _errs490 = errors;
if("normalize" !== data.operation){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/13/properties/operation/const",keyword:"const",params:{allowedValue: "normalize"},message:"must be equal to constant"}];
return false;
}
var valid95 = _errs490 === errors;
}
else {
var valid95 = true;
}
if(valid95){
if(data.complete !== undefined){
const _errs491 = errors;
if(true !== data.complete){
validate52.errors = [{instancePath:instancePath+"/complete",schemaPath:"#/oneOf/13/properties/complete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid95 = _errs491 === errors;
}
else {
var valid95 = true;
}
if(valid95){
if(data.sourceObservationsComplete !== undefined){
const _errs492 = errors;
if(true !== data.sourceObservationsComplete){
validate52.errors = [{instancePath:instancePath+"/sourceObservationsComplete",schemaPath:"#/oneOf/13/properties/sourceObservationsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid95 = _errs492 === errors;
}
else {
var valid95 = true;
}
if(valid95){
if(data.type !== undefined){
const _errs493 = errors;
if("normalization-preview-terminal" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/13/properties/type/const",keyword:"const",params:{allowedValue: "normalization-preview-terminal"},message:"must be equal to constant"}];
return false;
}
var valid95 = _errs493 === errors;
}
else {
var valid95 = true;
}
if(valid95){
if(data.code !== undefined){
const _errs494 = errors;
if(!(validate156(data.code, {instancePath:instancePath+"/code",parentData:data,parentDataProperty:"code",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate156.errors : vErrors.concat(validate156.errors);
errors = vErrors.length;
}
var valid95 = _errs494 === errors;
}
else {
var valid95 = true;
}
}
}
}
}
}
}
}
}
}
else if(tag0 === "selection"){
const _errs495 = errors;
const _errs497 = errors;
let valid98 = true;
const _errs498 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.configurationOrigin !== undefined){
let data230 = data.configurationOrigin;
const _errs499 = errors;
if(errors === _errs499){
if(data230 && typeof data230 == "object" && !Array.isArray(data230)){
if(data230.kind !== undefined){
let data231 = data230.kind;
if(!((data231 === "repository-file") || (data231 === "git-blob"))){
const err113 = {};
if(vErrors === null){
vErrors = [err113];
}
else {
vErrors.push(err113);
}
errors++;
}
}
}
else {
const err114 = {};
if(vErrors === null){
vErrors = [err114];
}
else {
vErrors.push(err114);
}
errors++;
}
}
}
}
var _valid36 = _errs498 === errors;
errors = _errs497;
if(vErrors !== null){
if(_errs497){
vErrors.length = _errs497;
}
else {
vErrors = null;
}
}
let ifClause3;
if(_valid36){
const _errs502 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing33;
if(((data.configurationBytesSha256 === undefined) && (missing33 = "configurationBytesSha256")) || ((data.configurationByteLength === undefined) && (missing33 = "configurationByteLength"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/14/allOf/0/then/required",keyword:"required",params:{missingProperty: missing33},message:"must have required property '"+missing33+"'"}];
return false;
}
}
var _valid36 = _errs502 === errors;
valid98 = _valid36;
if(valid98){
var props8 = {};
props8.configurationBytesSha256 = true;
props8.configurationByteLength = true;
props8.configurationOrigin = true;
}
ifClause3 = "then";
}
else {
const _errs503 = errors;
const _errs504 = errors;
const _errs505 = errors;
const _errs506 = errors;
let valid102 = false;
const _errs507 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing34;
if((data.configurationBytesSha256 === undefined) && (missing34 = "configurationBytesSha256")){
const err115 = {};
if(vErrors === null){
vErrors = [err115];
}
else {
vErrors.push(err115);
}
errors++;
}
}
var _valid37 = _errs507 === errors;
valid102 = valid102 || _valid37;
const _errs508 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing35;
if((data.configurationByteLength === undefined) && (missing35 = "configurationByteLength")){
const err116 = {};
if(vErrors === null){
vErrors = [err116];
}
else {
vErrors.push(err116);
}
errors++;
}
}
var _valid37 = _errs508 === errors;
valid102 = valid102 || _valid37;
if(!valid102){
const err117 = {};
if(vErrors === null){
vErrors = [err117];
}
else {
vErrors.push(err117);
}
errors++;
}
else {
errors = _errs506;
if(vErrors !== null){
if(_errs506){
vErrors.length = _errs506;
}
else {
vErrors = null;
}
}
}
var valid101 = _errs505 === errors;
if(valid101){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/14/allOf/0/else/not",keyword:"not",params:{},message:"must NOT be valid"}];
return false;
}
else {
errors = _errs504;
if(vErrors !== null){
if(_errs504){
vErrors.length = _errs504;
}
else {
vErrors = null;
}
}
}
var _valid36 = _errs503 === errors;
valid98 = _valid36;
ifClause3 = "else";
}
if(!valid98){
const err118 = {instancePath,schemaPath:"#/oneOf/14/allOf/0/if",keyword:"if",params:{failingKeyword: ifClause3},message:"must match \""+ifClause3+"\" schema"};
if(vErrors === null){
vErrors = [err118];
}
else {
vErrors.push(err118);
}
errors++;
validate52.errors = vErrors;
return false;
}
if(errors === _errs495){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing36;
if(((((((((((((((data.schemaVersion === undefined) && (missing36 = "schemaVersion")) || ((data.requestId === undefined) && (missing36 = "requestId"))) || ((data.type === undefined) && (missing36 = "type"))) || ((data.operationScope === undefined) && (missing36 = "operationScope"))) || ((data.root === undefined) && (missing36 = "root"))) || ((data.inputKind === undefined) && (missing36 = "inputKind"))) || ((data.selectedSourceCount === undefined) && (missing36 = "selectedSourceCount"))) || ((data.resources === undefined) && (missing36 = "resources"))) || ((data.configurationOrigin === undefined) && (missing36 = "configurationOrigin"))) || ((data.defaultPolicySha256 === undefined) && (missing36 = "defaultPolicySha256"))) || ((data.policyResolverInputsSha256 === undefined) && (missing36 = "policyResolverInputsSha256"))) || ((data.policyInputsSha256 === undefined) && (missing36 = "policyInputsSha256"))) || ((data.coreSourceInputsSha256 === undefined) && (missing36 = "coreSourceInputsSha256"))) || ((data.operation === undefined) && (missing36 = "operation"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/14/required",keyword:"required",params:{missingProperty: missing36},message:"must have required property '"+missing36+"'"}];
return false;
}
else {
const _errs509 = errors;
for(const key26 in data){
if(!(func3.call(schema19.oneOf[14].properties, key26))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/14/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key26},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs509 === errors){
if(data.operationScope !== undefined){
let data232 = data.operationScope;
const _errs510 = errors;
const _errs512 = errors;
let valid104 = false;
let passing2 = null;
const _errs513 = errors;
if(data232 && typeof data232 == "object" && !Array.isArray(data232)){
if(data232.kind !== undefined){
const _errs514 = errors;
if("repository" !== data232.kind){
const err119 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/0/properties/kind/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err119];
}
else {
vErrors.push(err119);
}
errors++;
}
var valid105 = _errs514 === errors;
}
else {
var valid105 = true;
}
if(valid105){
if(data232.policy !== undefined){
const _errs515 = errors;
if("repository" !== data232.policy){
const err120 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/0/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err120];
}
else {
vErrors.push(err120);
}
errors++;
}
var valid105 = _errs515 === errors;
}
else {
var valid105 = true;
}
}
}
var _valid38 = _errs513 === errors;
if(_valid38){
valid104 = true;
passing2 = 0;
var props9 = {};
props9.kind = true;
props9.policy = true;
}
const _errs516 = errors;
if(data232 && typeof data232 == "object" && !Array.isArray(data232)){
if(data232.kind !== undefined){
const _errs517 = errors;
if("selected-files" !== data232.kind){
const err121 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/1/properties/kind/const",keyword:"const",params:{allowedValue: "selected-files"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err121];
}
else {
vErrors.push(err121);
}
errors++;
}
var valid106 = _errs517 === errors;
}
else {
var valid106 = true;
}
if(valid106){
if(data232.policy !== undefined){
const _errs518 = errors;
if("repository" !== data232.policy){
const err122 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/1/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err122];
}
else {
vErrors.push(err122);
}
errors++;
}
var valid106 = _errs518 === errors;
}
else {
var valid106 = true;
}
if(valid106){
if(data232.completeRepositoryCheck !== undefined){
const _errs519 = errors;
if(false !== data232.completeRepositoryCheck){
const err123 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/1/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err123];
}
else {
vErrors.push(err123);
}
errors++;
}
var valid106 = _errs519 === errors;
}
else {
var valid106 = true;
}
}
}
}
var _valid38 = _errs516 === errors;
if(_valid38 && valid104){
valid104 = false;
passing2 = [passing2, 1];
}
else {
if(_valid38){
valid104 = true;
passing2 = 1;
if(props9 !== true){
props9 = props9 || {};
props9.kind = true;
props9.policy = true;
props9.completeRepositoryCheck = true;
}
}
const _errs520 = errors;
if(data232 && typeof data232 == "object" && !Array.isArray(data232)){
if(data232.kind !== undefined){
const _errs521 = errors;
if("stdin" !== data232.kind){
const err124 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/2/properties/kind/const",keyword:"const",params:{allowedValue: "stdin"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err124];
}
else {
vErrors.push(err124);
}
errors++;
}
var valid107 = _errs521 === errors;
}
else {
var valid107 = true;
}
if(valid107){
if(data232.policy !== undefined){
let data239 = data232.policy;
const _errs522 = errors;
if(!((data239 === "repository") || (data239 === "explicit-contract"))){
const err125 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/2/properties/policy/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[14].properties.operationScope.oneOf[2].properties.policy.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err125];
}
else {
vErrors.push(err125);
}
errors++;
}
var valid107 = _errs522 === errors;
}
else {
var valid107 = true;
}
if(valid107){
if(data232.completeRepositoryCheck !== undefined){
const _errs523 = errors;
if(false !== data232.completeRepositoryCheck){
const err126 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/2/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err126];
}
else {
vErrors.push(err126);
}
errors++;
}
var valid107 = _errs523 === errors;
}
else {
var valid107 = true;
}
}
}
}
var _valid38 = _errs520 === errors;
if(_valid38 && valid104){
valid104 = false;
passing2 = [passing2, 2];
}
else {
if(_valid38){
valid104 = true;
passing2 = 2;
if(props9 !== true){
props9 = props9 || {};
props9.kind = true;
props9.policy = true;
props9.completeRepositoryCheck = true;
}
}
const _errs524 = errors;
if(data232 && typeof data232 == "object" && !Array.isArray(data232)){
if(data232.kind !== undefined){
const _errs525 = errors;
if("immutable-git-json" !== data232.kind){
const err127 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/3/properties/kind/const",keyword:"const",params:{allowedValue: "immutable-git-json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err127];
}
else {
vErrors.push(err127);
}
errors++;
}
var valid108 = _errs525 === errors;
}
else {
var valid108 = true;
}
if(valid108){
if(data232.policy !== undefined){
const _errs526 = errors;
if("trusted-git" !== data232.policy){
const err128 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/3/properties/policy/const",keyword:"const",params:{allowedValue: "trusted-git"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err128];
}
else {
vErrors.push(err128);
}
errors++;
}
var valid108 = _errs526 === errors;
}
else {
var valid108 = true;
}
if(valid108){
if(data232.completeRepositoryCheck !== undefined){
const _errs527 = errors;
if(false !== data232.completeRepositoryCheck){
const err129 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/14/properties/operationScope/oneOf/3/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err129];
}
else {
vErrors.push(err129);
}
errors++;
}
var valid108 = _errs527 === errors;
}
else {
var valid108 = true;
}
}
}
}
var _valid38 = _errs524 === errors;
if(_valid38 && valid104){
valid104 = false;
passing2 = [passing2, 3];
}
else {
if(_valid38){
valid104 = true;
passing2 = 3;
if(props9 !== true){
props9 = props9 || {};
props9.kind = true;
props9.policy = true;
props9.completeRepositoryCheck = true;
}
}
}
}
}
if(!valid104){
const err130 = {instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/14/properties/operationScope/oneOf",keyword:"oneOf",params:{passingSchemas: passing2},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err130];
}
else {
vErrors.push(err130);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs512;
if(vErrors !== null){
if(_errs512){
vErrors.length = _errs512;
}
else {
vErrors = null;
}
}
}
if(errors === _errs510){
if(data232 && typeof data232 == "object" && !Array.isArray(data232)){
let missing37;
if((((data232.kind === undefined) && (missing37 = "kind")) || ((data232.policy === undefined) && (missing37 = "policy"))) || ((data232.completeRepositoryCheck === undefined) && (missing37 = "completeRepositoryCheck"))){
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/14/properties/operationScope/required",keyword:"required",params:{missingProperty: missing37},message:"must have required property '"+missing37+"'"}];
return false;
}
else {
const _errs528 = errors;
for(const key27 in data232){
if(!(((key27 === "kind") || (key27 === "policy")) || (key27 === "completeRepositoryCheck"))){
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/14/properties/operationScope/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key27},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs528 === errors){
if(data232.kind !== undefined){
let data244 = data232.kind;
const _errs529 = errors;
if(!((data244 === "selected-files") || (data244 === "stdin"))){
validate52.errors = [{instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/14/properties/operationScope/properties/kind/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[14].properties.operationScope.properties.kind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid109 = _errs529 === errors;
}
else {
var valid109 = true;
}
if(valid109){
if(data232.policy !== undefined){
const _errs530 = errors;
if("repository" !== data232.policy){
validate52.errors = [{instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/14/properties/operationScope/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"}];
return false;
}
var valid109 = _errs530 === errors;
}
else {
var valid109 = true;
}
if(valid109){
if(data232.completeRepositoryCheck !== undefined){
const _errs531 = errors;
if(false !== data232.completeRepositoryCheck){
validate52.errors = [{instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/14/properties/operationScope/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"}];
return false;
}
var valid109 = _errs531 === errors;
}
else {
var valid109 = true;
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/14/properties/operationScope/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid103 = _errs510 === errors;
}
else {
var valid103 = true;
}
if(valid103){
if(data.configurationOrigin !== undefined){
let data247 = data.configurationOrigin;
const _errs532 = errors;
if(errors === _errs532){
if(data247 && typeof data247 == "object" && !Array.isArray(data247)){
if(data247.kind !== undefined){
let data248 = data247.kind;
if(!((data248 === "repository-file") || (data248 === "repository-absence"))){
validate52.errors = [{instancePath:instancePath+"/configurationOrigin/kind",schemaPath:"#/oneOf/14/properties/configurationOrigin/properties/kind/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[14].properties.configurationOrigin.properties.kind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/configurationOrigin",schemaPath:"#/oneOf/14/properties/configurationOrigin/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid103 = _errs532 === errors;
}
else {
var valid103 = true;
}
if(valid103){
if(data.type !== undefined){
const _errs535 = errors;
if("selection" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/14/properties/type/const",keyword:"const",params:{allowedValue: "selection"},message:"must be equal to constant"}];
return false;
}
var valid103 = _errs535 === errors;
}
else {
var valid103 = true;
}
if(valid103){
if(data.operation !== undefined){
let data250 = data.operation;
const _errs536 = errors;
if(!(((data250 === "check") || (data250 === "format")) || (data250 === "normalize"))){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/14/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[14].properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid103 = _errs536 === errors;
}
else {
var valid103 = true;
}
}
}
}
}
}
}
}
}
else if(tag0 === "selection-terminal"){
const _errs537 = errors;
const _errs539 = errors;
let valid113 = true;
const _errs540 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.inputKind !== undefined){
if("physical" !== data.inputKind){
const err131 = {};
if(vErrors === null){
vErrors = [err131];
}
else {
vErrors.push(err131);
}
errors++;
}
}
}
var _valid39 = _errs540 === errors;
errors = _errs539;
if(vErrors !== null){
if(_errs539){
vErrors.length = _errs539;
}
else {
vErrors = null;
}
}
let ifClause4;
if(_valid39){
const _errs542 = errors;
const _errs543 = errors;
const _errs544 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing38;
if((data.inputComplete === undefined) && (missing38 = "inputComplete")){
const err132 = {};
if(vErrors === null){
vErrors = [err132];
}
else {
vErrors.push(err132);
}
errors++;
}
}
var valid115 = _errs544 === errors;
if(valid115){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/15/allOf/0/then/not",keyword:"not",params:{},message:"must NOT be valid"}];
return false;
}
else {
errors = _errs543;
if(vErrors !== null){
if(_errs543){
vErrors.length = _errs543;
}
else {
vErrors = null;
}
}
}
if(errors === _errs542){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing39;
if((data.sourceObservationsComplete === undefined) && (missing39 = "sourceObservationsComplete")){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/15/allOf/0/then/required",keyword:"required",params:{missingProperty: missing39},message:"must have required property '"+missing39+"'"}];
return false;
}
else {
if(data.sourceObservationsComplete !== undefined){
if(true !== data.sourceObservationsComplete){
validate52.errors = [{instancePath:instancePath+"/sourceObservationsComplete",schemaPath:"#/oneOf/15/allOf/0/then/properties/sourceObservationsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
}
}
}
}
var _valid39 = _errs542 === errors;
valid113 = _valid39;
if(valid113){
var props10 = {};
props10.sourceObservationsComplete = true;
props10.inputKind = true;
}
ifClause4 = "then";
}
else {
const _errs546 = errors;
const _errs547 = errors;
const _errs548 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing40;
if((data.sourceObservationsComplete === undefined) && (missing40 = "sourceObservationsComplete")){
const err133 = {};
if(vErrors === null){
vErrors = [err133];
}
else {
vErrors.push(err133);
}
errors++;
}
}
var valid117 = _errs548 === errors;
if(valid117){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/15/allOf/0/else/not",keyword:"not",params:{},message:"must NOT be valid"}];
return false;
}
else {
errors = _errs547;
if(vErrors !== null){
if(_errs547){
vErrors.length = _errs547;
}
else {
vErrors = null;
}
}
}
if(errors === _errs546){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing41;
if((data.inputComplete === undefined) && (missing41 = "inputComplete")){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/15/allOf/0/else/required",keyword:"required",params:{missingProperty: missing41},message:"must have required property '"+missing41+"'"}];
return false;
}
else {
if(data.inputComplete !== undefined){
if(true !== data.inputComplete){
validate52.errors = [{instancePath:instancePath+"/inputComplete",schemaPath:"#/oneOf/15/allOf/0/else/properties/inputComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
}
}
}
}
var _valid39 = _errs546 === errors;
valid113 = _valid39;
if(valid113){
if(props10 !== true){
props10 = props10 || {};
props10.inputComplete = true;
}
}
ifClause4 = "else";
}
if(!valid113){
const err134 = {instancePath,schemaPath:"#/oneOf/15/allOf/0/if",keyword:"if",params:{failingKeyword: ifClause4},message:"must match \""+ifClause4+"\" schema"};
if(vErrors === null){
vErrors = [err134];
}
else {
vErrors.push(err134);
}
errors++;
validate52.errors = vErrors;
return false;
}
if(errors === _errs537){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing42;
if((((((((((((((data.schemaVersion === undefined) && (missing42 = "schemaVersion")) || ((data.requestId === undefined) && (missing42 = "requestId"))) || ((data.type === undefined) && (missing42 = "type"))) || ((data.operationScope === undefined) && (missing42 = "operationScope"))) || ((data.inputKind === undefined) && (missing42 = "inputKind"))) || ((data.selectedSourceCount === undefined) && (missing42 = "selectedSourceCount"))) || ((data.completedSourceCount === undefined) && (missing42 = "completedSourceCount"))) || ((data.complete === undefined) && (missing42 = "complete"))) || ((data.diagnosticsComplete === undefined) && (missing42 = "diagnosticsComplete"))) || ((data.qualityPassed === undefined) && (missing42 = "qualityPassed"))) || ((data.contractSatisfied === undefined) && (missing42 = "contractSatisfied"))) || ((data.policyObservationComplete === undefined) && (missing42 = "policyObservationComplete"))) || ((data.operation === undefined) && (missing42 = "operation"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/15/required",keyword:"required",params:{missingProperty: missing42},message:"must have required property '"+missing42+"'"}];
return false;
}
else {
const _errs550 = errors;
for(const key28 in data){
if(!(func3.call(schema19.oneOf[15].properties, key28))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/15/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key28},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs550 === errors){
if(data.operationScope !== undefined){
let data254 = data.operationScope;
const _errs551 = errors;
const _errs553 = errors;
let valid120 = false;
let passing3 = null;
const _errs554 = errors;
if(data254 && typeof data254 == "object" && !Array.isArray(data254)){
if(data254.kind !== undefined){
const _errs555 = errors;
if("repository" !== data254.kind){
const err135 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/0/properties/kind/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err135];
}
else {
vErrors.push(err135);
}
errors++;
}
var valid121 = _errs555 === errors;
}
else {
var valid121 = true;
}
if(valid121){
if(data254.policy !== undefined){
const _errs556 = errors;
if("repository" !== data254.policy){
const err136 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/0/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err136];
}
else {
vErrors.push(err136);
}
errors++;
}
var valid121 = _errs556 === errors;
}
else {
var valid121 = true;
}
}
}
var _valid40 = _errs554 === errors;
if(_valid40){
valid120 = true;
passing3 = 0;
var props11 = {};
props11.kind = true;
props11.policy = true;
}
const _errs557 = errors;
if(data254 && typeof data254 == "object" && !Array.isArray(data254)){
if(data254.kind !== undefined){
const _errs558 = errors;
if("selected-files" !== data254.kind){
const err137 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/1/properties/kind/const",keyword:"const",params:{allowedValue: "selected-files"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err137];
}
else {
vErrors.push(err137);
}
errors++;
}
var valid122 = _errs558 === errors;
}
else {
var valid122 = true;
}
if(valid122){
if(data254.policy !== undefined){
const _errs559 = errors;
if("repository" !== data254.policy){
const err138 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/1/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err138];
}
else {
vErrors.push(err138);
}
errors++;
}
var valid122 = _errs559 === errors;
}
else {
var valid122 = true;
}
if(valid122){
if(data254.completeRepositoryCheck !== undefined){
const _errs560 = errors;
if(false !== data254.completeRepositoryCheck){
const err139 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/1/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err139];
}
else {
vErrors.push(err139);
}
errors++;
}
var valid122 = _errs560 === errors;
}
else {
var valid122 = true;
}
}
}
}
var _valid40 = _errs557 === errors;
if(_valid40 && valid120){
valid120 = false;
passing3 = [passing3, 1];
}
else {
if(_valid40){
valid120 = true;
passing3 = 1;
if(props11 !== true){
props11 = props11 || {};
props11.kind = true;
props11.policy = true;
props11.completeRepositoryCheck = true;
}
}
const _errs561 = errors;
if(data254 && typeof data254 == "object" && !Array.isArray(data254)){
if(data254.kind !== undefined){
const _errs562 = errors;
if("stdin" !== data254.kind){
const err140 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/2/properties/kind/const",keyword:"const",params:{allowedValue: "stdin"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err140];
}
else {
vErrors.push(err140);
}
errors++;
}
var valid123 = _errs562 === errors;
}
else {
var valid123 = true;
}
if(valid123){
if(data254.policy !== undefined){
let data261 = data254.policy;
const _errs563 = errors;
if(!((data261 === "repository") || (data261 === "explicit-contract"))){
const err141 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/2/properties/policy/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[15].properties.operationScope.oneOf[2].properties.policy.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err141];
}
else {
vErrors.push(err141);
}
errors++;
}
var valid123 = _errs563 === errors;
}
else {
var valid123 = true;
}
if(valid123){
if(data254.completeRepositoryCheck !== undefined){
const _errs564 = errors;
if(false !== data254.completeRepositoryCheck){
const err142 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/2/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err142];
}
else {
vErrors.push(err142);
}
errors++;
}
var valid123 = _errs564 === errors;
}
else {
var valid123 = true;
}
}
}
}
var _valid40 = _errs561 === errors;
if(_valid40 && valid120){
valid120 = false;
passing3 = [passing3, 2];
}
else {
if(_valid40){
valid120 = true;
passing3 = 2;
if(props11 !== true){
props11 = props11 || {};
props11.kind = true;
props11.policy = true;
props11.completeRepositoryCheck = true;
}
}
const _errs565 = errors;
if(data254 && typeof data254 == "object" && !Array.isArray(data254)){
if(data254.kind !== undefined){
const _errs566 = errors;
if("immutable-git-json" !== data254.kind){
const err143 = {instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/3/properties/kind/const",keyword:"const",params:{allowedValue: "immutable-git-json"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err143];
}
else {
vErrors.push(err143);
}
errors++;
}
var valid124 = _errs566 === errors;
}
else {
var valid124 = true;
}
if(valid124){
if(data254.policy !== undefined){
const _errs567 = errors;
if("trusted-git" !== data254.policy){
const err144 = {instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/3/properties/policy/const",keyword:"const",params:{allowedValue: "trusted-git"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err144];
}
else {
vErrors.push(err144);
}
errors++;
}
var valid124 = _errs567 === errors;
}
else {
var valid124 = true;
}
if(valid124){
if(data254.completeRepositoryCheck !== undefined){
const _errs568 = errors;
if(false !== data254.completeRepositoryCheck){
const err145 = {instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/15/properties/operationScope/oneOf/3/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err145];
}
else {
vErrors.push(err145);
}
errors++;
}
var valid124 = _errs568 === errors;
}
else {
var valid124 = true;
}
}
}
}
var _valid40 = _errs565 === errors;
if(_valid40 && valid120){
valid120 = false;
passing3 = [passing3, 3];
}
else {
if(_valid40){
valid120 = true;
passing3 = 3;
if(props11 !== true){
props11 = props11 || {};
props11.kind = true;
props11.policy = true;
props11.completeRepositoryCheck = true;
}
}
}
}
}
if(!valid120){
const err146 = {instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/15/properties/operationScope/oneOf",keyword:"oneOf",params:{passingSchemas: passing3},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err146];
}
else {
vErrors.push(err146);
}
errors++;
validate52.errors = vErrors;
return false;
}
else {
errors = _errs553;
if(vErrors !== null){
if(_errs553){
vErrors.length = _errs553;
}
else {
vErrors = null;
}
}
}
if(errors === _errs551){
if(data254 && typeof data254 == "object" && !Array.isArray(data254)){
let missing43;
if((((data254.kind === undefined) && (missing43 = "kind")) || ((data254.policy === undefined) && (missing43 = "policy"))) || ((data254.completeRepositoryCheck === undefined) && (missing43 = "completeRepositoryCheck"))){
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/15/properties/operationScope/required",keyword:"required",params:{missingProperty: missing43},message:"must have required property '"+missing43+"'"}];
return false;
}
else {
const _errs569 = errors;
for(const key29 in data254){
if(!(((key29 === "kind") || (key29 === "policy")) || (key29 === "completeRepositoryCheck"))){
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/15/properties/operationScope/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key29},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs569 === errors){
if(data254.kind !== undefined){
let data266 = data254.kind;
const _errs570 = errors;
if(!((data266 === "selected-files") || (data266 === "stdin"))){
validate52.errors = [{instancePath:instancePath+"/operationScope/kind",schemaPath:"#/oneOf/15/properties/operationScope/properties/kind/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[15].properties.operationScope.properties.kind.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid125 = _errs570 === errors;
}
else {
var valid125 = true;
}
if(valid125){
if(data254.policy !== undefined){
const _errs571 = errors;
if("repository" !== data254.policy){
validate52.errors = [{instancePath:instancePath+"/operationScope/policy",schemaPath:"#/oneOf/15/properties/operationScope/properties/policy/const",keyword:"const",params:{allowedValue: "repository"},message:"must be equal to constant"}];
return false;
}
var valid125 = _errs571 === errors;
}
else {
var valid125 = true;
}
if(valid125){
if(data254.completeRepositoryCheck !== undefined){
const _errs572 = errors;
if(false !== data254.completeRepositoryCheck){
validate52.errors = [{instancePath:instancePath+"/operationScope/completeRepositoryCheck",schemaPath:"#/oneOf/15/properties/operationScope/properties/completeRepositoryCheck/const",keyword:"const",params:{allowedValue: false},message:"must be equal to constant"}];
return false;
}
var valid125 = _errs572 === errors;
}
else {
var valid125 = true;
}
}
}
}
}
}
else {
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/15/properties/operationScope/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid119 = _errs551 === errors;
}
else {
var valid119 = true;
}
if(valid119){
if(data.complete !== undefined){
const _errs573 = errors;
if(true !== data.complete){
validate52.errors = [{instancePath:instancePath+"/complete",schemaPath:"#/oneOf/15/properties/complete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid119 = _errs573 === errors;
}
else {
var valid119 = true;
}
if(valid119){
if(data.diagnosticsComplete !== undefined){
const _errs574 = errors;
if(true !== data.diagnosticsComplete){
validate52.errors = [{instancePath:instancePath+"/diagnosticsComplete",schemaPath:"#/oneOf/15/properties/diagnosticsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid119 = _errs574 === errors;
}
else {
var valid119 = true;
}
if(valid119){
if(data.policyObservationComplete !== undefined){
const _errs575 = errors;
if(true !== data.policyObservationComplete){
validate52.errors = [{instancePath:instancePath+"/policyObservationComplete",schemaPath:"#/oneOf/15/properties/policyObservationComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid119 = _errs575 === errors;
}
else {
var valid119 = true;
}
if(valid119){
if(data.type !== undefined){
const _errs576 = errors;
if("selection-terminal" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/15/properties/type/const",keyword:"const",params:{allowedValue: "selection-terminal"},message:"must be equal to constant"}];
return false;
}
var valid119 = _errs576 === errors;
}
else {
var valid119 = true;
}
if(valid119){
if(data.operation !== undefined){
const _errs577 = errors;
if(!(data.operation === "check")){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/15/properties/operation/enum",keyword:"enum",params:{allowedValues: schema19.oneOf[15].properties.operation.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid119 = _errs577 === errors;
}
else {
var valid119 = true;
}
}
}
}
}
}
}
}
}
}
}
else if(tag0 === "format-preview-change"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing44;
if((((((((((((((data.schemaVersion === undefined) && (missing44 = "schemaVersion")) || ((data.requestId === undefined) && (missing44 = "requestId"))) || ((data.type === undefined) && (missing44 = "type"))) || ((data.operation === undefined) && (missing44 = "operation"))) || ((data.path === undefined) && (missing44 = "path"))) || ((data.changed === undefined) && (missing44 = "changed"))) || ((data.sourceSha256 === undefined) && (missing44 = "sourceSha256"))) || ((data.sourceByteLength === undefined) && (missing44 = "sourceByteLength"))) || ((data.candidateSha256 === undefined) && (missing44 = "candidateSha256"))) || ((data.candidateByteLength === undefined) && (missing44 = "candidateByteLength"))) || ((data.coreSourceInputsSha256 === undefined) && (missing44 = "coreSourceInputsSha256"))) || ((data.icuVersion === undefined) && (missing44 = "icuVersion"))) || ((data.unicodeVersion === undefined) && (missing44 = "unicodeVersion"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/16/required",keyword:"required",params:{missingProperty: missing44},message:"must have required property '"+missing44+"'"}];
return false;
}
else {
const _errs579 = errors;
for(const key30 in data){
if(!(func3.call(schema19.oneOf[16].properties, key30))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/16/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key30},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs579 === errors){
if(data.operationScope !== undefined){
var valid127 = false;
validate52.errors = [{instancePath:instancePath+"/operationScope",schemaPath:"#/oneOf/16/properties/operationScope/false schema",keyword:"false schema",params:{},message:"boolean schema is false"}];
return false;
}
else {
var valid127 = true;
}
if(valid127){
if(data.operation !== undefined){
const _errs580 = errors;
if("format" !== data.operation){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/16/properties/operation/const",keyword:"const",params:{allowedValue: "format"},message:"must be equal to constant"}];
return false;
}
var valid127 = _errs580 === errors;
}
else {
var valid127 = true;
}
if(valid127){
if(data.type !== undefined){
const _errs581 = errors;
if("format-preview-change" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/16/properties/type/const",keyword:"const",params:{allowedValue: "format-preview-change"},message:"must be equal to constant"}];
return false;
}
var valid127 = _errs581 === errors;
}
else {
var valid127 = true;
}
}
}
}
}
}
}
else if(tag0 === "format-preview-terminal"){
const _errs582 = errors;
const _errs584 = errors;
let valid130 = true;
const _errs585 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.preflightComplete !== undefined){
if(true !== data.preflightComplete){
const err147 = {};
if(vErrors === null){
vErrors = [err147];
}
else {
vErrors.push(err147);
}
errors++;
}
}
}
var _valid41 = _errs585 === errors;
errors = _errs584;
if(vErrors !== null){
if(_errs584){
vErrors.length = _errs584;
}
else {
vErrors = null;
}
}
let ifClause5;
if(_valid41){
const _errs587 = errors;
const _errs588 = errors;
const _errs589 = errors;
const _errs590 = errors;
let valid133 = false;
const _errs591 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing45;
if((data.message === undefined) && (missing45 = "message")){
const err148 = {};
if(vErrors === null){
vErrors = [err148];
}
else {
vErrors.push(err148);
}
errors++;
}
}
var _valid42 = _errs591 === errors;
valid133 = valid133 || _valid42;
const _errs592 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing46;
if((data.code === undefined) && (missing46 = "code")){
const err149 = {};
if(vErrors === null){
vErrors = [err149];
}
else {
vErrors.push(err149);
}
errors++;
}
}
var _valid42 = _errs592 === errors;
valid133 = valid133 || _valid42;
if(!valid133){
const err150 = {};
if(vErrors === null){
vErrors = [err150];
}
else {
vErrors.push(err150);
}
errors++;
}
else {
errors = _errs590;
if(vErrors !== null){
if(_errs590){
vErrors.length = _errs590;
}
else {
vErrors = null;
}
}
}
var valid132 = _errs589 === errors;
if(valid132){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/17/allOf/0/then/not",keyword:"not",params:{},message:"must NOT be valid"}];
return false;
}
else {
errors = _errs588;
if(vErrors !== null){
if(_errs588){
vErrors.length = _errs588;
}
else {
vErrors = null;
}
}
}
if(errors === _errs587){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing47;
if(((((data.selectedPathCount === undefined) && (missing47 = "selectedPathCount")) || ((data.changedPathCount === undefined) && (missing47 = "changedPathCount"))) || ((data.qualityPassed === undefined) && (missing47 = "qualityPassed"))) || ((data.findingCount === undefined) && (missing47 = "findingCount"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/17/allOf/0/then/required",keyword:"required",params:{missingProperty: missing47},message:"must have required property '"+missing47+"'"}];
return false;
}
}
}
var _valid41 = _errs587 === errors;
valid130 = _valid41;
ifClause5 = "then";
}
else {
const _errs593 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
let missing48;
if(((data.code === undefined) && (missing48 = "code")) || ((data.message === undefined) && (missing48 = "message"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/17/allOf/0/else/required",keyword:"required",params:{missingProperty: missing48},message:"must have required property '"+missing48+"'"}];
return false;
}
}
var _valid41 = _errs593 === errors;
valid130 = _valid41;
ifClause5 = "else";
}
if(!valid130){
const err151 = {instancePath,schemaPath:"#/oneOf/17/allOf/0/if",keyword:"if",params:{failingKeyword: ifClause5},message:"must match \""+ifClause5+"\" schema"};
if(vErrors === null){
vErrors = [err151];
}
else {
vErrors.push(err151);
}
errors++;
validate52.errors = vErrors;
return false;
}
if(errors === _errs582){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing49;
if((((((((((((data.schemaVersion === undefined) && (missing49 = "schemaVersion")) || ((data.requestId === undefined) && (missing49 = "requestId"))) || ((data.operation === undefined) && (missing49 = "operation"))) || ((data.complete === undefined) && (missing49 = "complete"))) || ((data.preflightComplete === undefined) && (missing49 = "preflightComplete"))) || ((data.sourceObservationsComplete === undefined) && (missing49 = "sourceObservationsComplete"))) || ((data.coreSourceInputsSha256 === undefined) && (missing49 = "coreSourceInputsSha256"))) || ((data.icuVersion === undefined) && (missing49 = "icuVersion"))) || ((data.unicodeVersion === undefined) && (missing49 = "unicodeVersion"))) || ((data.operationScope === undefined) && (missing49 = "operationScope"))) || ((data.selectionBasis === undefined) && (missing49 = "selectionBasis"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/17/required",keyword:"required",params:{missingProperty: missing49},message:"must have required property '"+missing49+"'"}];
return false;
}
else {
const _errs594 = errors;
for(const key31 in data){
if(!(func3.call(schema19.oneOf[17].properties, key31))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/17/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key31},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs594 === errors){
if(data.operation !== undefined){
const _errs595 = errors;
if("format" !== data.operation){
validate52.errors = [{instancePath:instancePath+"/operation",schemaPath:"#/oneOf/17/properties/operation/const",keyword:"const",params:{allowedValue: "format"},message:"must be equal to constant"}];
return false;
}
var valid134 = _errs595 === errors;
}
else {
var valid134 = true;
}
if(valid134){
if(data.complete !== undefined){
const _errs596 = errors;
if(true !== data.complete){
validate52.errors = [{instancePath:instancePath+"/complete",schemaPath:"#/oneOf/17/properties/complete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid134 = _errs596 === errors;
}
else {
var valid134 = true;
}
if(valid134){
if(data.sourceObservationsComplete !== undefined){
const _errs597 = errors;
if(true !== data.sourceObservationsComplete){
validate52.errors = [{instancePath:instancePath+"/sourceObservationsComplete",schemaPath:"#/oneOf/17/properties/sourceObservationsComplete/const",keyword:"const",params:{allowedValue: true},message:"must be equal to constant"}];
return false;
}
var valid134 = _errs597 === errors;
}
else {
var valid134 = true;
}
if(valid134){
if(data.type !== undefined){
const _errs598 = errors;
if("format-preview-terminal" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/17/properties/type/const",keyword:"const",params:{allowedValue: "format-preview-terminal"},message:"must be equal to constant"}];
return false;
}
var valid134 = _errs598 === errors;
}
else {
var valid134 = true;
}
if(valid134){
if(data.code !== undefined){
const _errs599 = errors;
if(!(validate156(data.code, {instancePath:instancePath+"/code",parentData:data,parentDataProperty:"code",rootData,dynamicAnchors}))){
vErrors = vErrors === null ? validate156.errors : vErrors.concat(validate156.errors);
errors = vErrors.length;
}
var valid134 = _errs599 === errors;
}
else {
var valid134 = true;
}
}
}
}
}
}
}
}
}
}
else if(tag0 === "source-excluded"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing50;
if((((((((data.schemaVersion === undefined) && (missing50 = "schemaVersion")) || ((data.requestId === undefined) && (missing50 = "requestId"))) || ((data.type === undefined) && (missing50 = "type"))) || ((data.path === undefined) && (missing50 = "path"))) || ((data.pattern === undefined) && (missing50 = "pattern"))) || ((data.matchedPath === undefined) && (missing50 = "matchedPath"))) || ((data.tracked === undefined) && (missing50 = "tracked"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/18/required",keyword:"required",params:{missingProperty: missing50},message:"must have required property '"+missing50+"'"}];
return false;
}
else {
const _errs601 = errors;
for(const key32 in data){
if(!(((((((key32 === "schemaVersion") || (key32 === "requestId")) || (key32 === "type")) || (key32 === "path")) || (key32 === "pattern")) || (key32 === "matchedPath")) || (key32 === "tracked"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/18/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key32},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs601 === errors){
if(data.type !== undefined){
const _errs602 = errors;
if("source-excluded" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/18/properties/type/const",keyword:"const",params:{allowedValue: "source-excluded"},message:"must be equal to constant"}];
return false;
}
var valid136 = _errs602 === errors;
}
else {
var valid136 = true;
}
if(valid136){
if(data.path !== undefined){
let data284 = data.path;
const _errs603 = errors;
if(errors === _errs603){
if(typeof data284 === "string"){
if(func1(data284) < 1){
validate52.errors = [{instancePath:instancePath+"/path",schemaPath:"#/oneOf/18/properties/path/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/path",schemaPath:"#/oneOf/18/properties/path/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid136 = _errs603 === errors;
}
else {
var valid136 = true;
}
if(valid136){
if(data.pattern !== undefined){
let data285 = data.pattern;
const _errs605 = errors;
if(errors === _errs605){
if(typeof data285 === "string"){
if(func1(data285) < 1){
validate52.errors = [{instancePath:instancePath+"/pattern",schemaPath:"#/oneOf/18/properties/pattern/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/pattern",schemaPath:"#/oneOf/18/properties/pattern/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid136 = _errs605 === errors;
}
else {
var valid136 = true;
}
if(valid136){
if(data.matchedPath !== undefined){
let data286 = data.matchedPath;
const _errs607 = errors;
if(errors === _errs607){
if(typeof data286 === "string"){
if(func1(data286) < 1){
validate52.errors = [{instancePath:instancePath+"/matchedPath",schemaPath:"#/oneOf/18/properties/matchedPath/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/matchedPath",schemaPath:"#/oneOf/18/properties/matchedPath/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid136 = _errs607 === errors;
}
else {
var valid136 = true;
}
if(valid136){
if(data.tracked !== undefined){
const _errs609 = errors;
if(typeof data.tracked !== "boolean"){
validate52.errors = [{instancePath:instancePath+"/tracked",schemaPath:"#/oneOf/18/properties/tracked/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid136 = _errs609 === errors;
}
else {
var valid136 = true;
}
}
}
}
}
}
}
}
}
else if(tag0 === "directory-excluded"){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing51;
if(((((((data.schemaVersion === undefined) && (missing51 = "schemaVersion")) || ((data.requestId === undefined) && (missing51 = "requestId"))) || ((data.type === undefined) && (missing51 = "type"))) || ((data.path === undefined) && (missing51 = "path"))) || ((data.pattern === undefined) && (missing51 = "pattern"))) || ((data.matchedPath === undefined) && (missing51 = "matchedPath"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/19/required",keyword:"required",params:{missingProperty: missing51},message:"must have required property '"+missing51+"'"}];
return false;
}
else {
const _errs612 = errors;
for(const key33 in data){
if(!((((((key33 === "schemaVersion") || (key33 === "requestId")) || (key33 === "type")) || (key33 === "path")) || (key33 === "pattern")) || (key33 === "matchedPath"))){
validate52.errors = [{instancePath,schemaPath:"#/oneOf/19/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key33},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs612 === errors){
if(data.type !== undefined){
const _errs613 = errors;
if("directory-excluded" !== data.type){
validate52.errors = [{instancePath:instancePath+"/type",schemaPath:"#/oneOf/19/properties/type/const",keyword:"const",params:{allowedValue: "directory-excluded"},message:"must be equal to constant"}];
return false;
}
var valid138 = _errs613 === errors;
}
else {
var valid138 = true;
}
if(valid138){
if(data.path !== undefined){
let data289 = data.path;
const _errs614 = errors;
if(errors === _errs614){
if(typeof data289 === "string"){
if(func1(data289) < 1){
validate52.errors = [{instancePath:instancePath+"/path",schemaPath:"#/oneOf/19/properties/path/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/path",schemaPath:"#/oneOf/19/properties/path/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid138 = _errs614 === errors;
}
else {
var valid138 = true;
}
if(valid138){
if(data.pattern !== undefined){
let data290 = data.pattern;
const _errs616 = errors;
if(errors === _errs616){
if(typeof data290 === "string"){
if(func1(data290) < 1){
validate52.errors = [{instancePath:instancePath+"/pattern",schemaPath:"#/oneOf/19/properties/pattern/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/pattern",schemaPath:"#/oneOf/19/properties/pattern/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid138 = _errs616 === errors;
}
else {
var valid138 = true;
}
if(valid138){
if(data.matchedPath !== undefined){
let data291 = data.matchedPath;
const _errs618 = errors;
if(errors === _errs618){
if(typeof data291 === "string"){
if(func1(data291) < 1){
validate52.errors = [{instancePath:instancePath+"/matchedPath",schemaPath:"#/oneOf/19/properties/matchedPath/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
else {
validate52.errors = [{instancePath:instancePath+"/matchedPath",schemaPath:"#/oneOf/19/properties/matchedPath/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
var valid138 = _errs618 === errors;
}
else {
var valid138 = true;
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/discriminator",keyword:"discriminator",params:{error: "mapping", tag: "type", tagValue: tag0},message:"value of tag \"type\" must be in oneOf"}];
return false;
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/discriminator",keyword:"discriminator",params:{error: "tag", tag: "type", tagValue: tag0},message:"tag \"type\" must be string"}];
return false;
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
else {
validate52.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate52.errors = vErrors;
return errors === 0;
}
validate52.evaluated = {"props":true,"dynamicProps":false,"dynamicItems":false};

