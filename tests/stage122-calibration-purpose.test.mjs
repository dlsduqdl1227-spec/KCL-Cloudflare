import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assessment = fs.readFileSync(path.join(root, "public", "assessment", "index.html"), "utf8");
const rpc = fs.readFileSync(path.join(root, "functions", "api", "rpc.js"), "utf8");

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} function not found`);
  const open = source.indexOf("{", start);
  let depth = 0, quote = "", escaped = false;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth += 1;
    if (ch === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`${name} function incomplete`);
}

assert.match(assessment, /id="btn-eval"[^>]*>대회 평가 시작/);
assert.match(assessment, /id="btn-calibration-all"[^>]*>전체 켈리브레이션</);
assert.match(assessment, /id="btn-calibration-team"[^>]*>팀별 켈리브레이션</);
assert.ok(assessment.indexOf('id="btn-calibration-station"') < assessment.indexOf('id="btn-eval"'), "Calibration entry must appear before evaluation");
assert.ok(assessment.indexOf('id="btn-eval"') < assessment.indexOf('id="btn-review"'), "Evaluation must appear before personal review");
assert.ok(assessment.indexOf('id="btn-review"') < assessment.indexOf('id="btn-calibration"'), "Personal review must appear before calibration results");
assert.match(extractFunction(assessment, "evaluationTeamForSubmit_"), /전체 켈리브레이션팀/);
assert.match(extractFunction(assessment, "goCalibration"), /setEvaluationPurpose_\('calibration', scope\)/);
assert.match(extractFunction(assessment, "updateSelectReviewButton_"), /스테이션 켈리브레이션/);
assert.match(extractFunction(assessment, "updateSelectReviewButton_"), /전체 켈리브레이션/);
assert.match(extractFunction(assessment, "updateSelectReviewButton_"), /내 평가 검수/);

const purposeContext = { _selComp:{code:"IKRC"}, judgeTeamForSubmit:()=>"2팀" };
vm.createContext(purposeContext);
vm.runInContext([
  "var _evaluationPurpose={type:'competition',scope:'',label:'대회평가'};",
  extractFunction(assessment, "setEvaluationPurpose_"),
  extractFunction(assessment, "isActiveCalibrationMode_"),
  extractFunction(assessment, "evaluationTeamForSubmit_"),
].join("\n"), purposeContext);
purposeContext.setEvaluationPurpose_("calibration", "all");
assert.equal(purposeContext.evaluationTeamForSubmit_(), "전체 켈리브레이션팀");
purposeContext.setEvaluationPurpose_("calibration", "team");
assert.equal(purposeContext.evaluationTeamForSubmit_(), "2팀");
purposeContext.setEvaluationPurpose_("competition");
assert.equal(purposeContext.evaluationTeamForSubmit_(), "2팀");

const securedTeamSource = extractFunction(rpc, "submitScores");
assert.match(securedTeamSource, /calibration:all[^\n]*전체 켈리브레이션팀/);
assert.match(extractFunction(rpc, "ikrcCalibrationRows_"), /!isCalibrationMode_\(mode\)/);
assert.match(extractFunction(rpc, "ikrcCalibrationRows_"), /팀별/);
assert.doesNotMatch(extractFunction(rpc, "shouldCountItemInRanking_"), /MOB[^\n]*isHeadRole_/);
assert.match(extractFunction(assessment, "renderKcrProcessSelect_"), /프로세스 구분 없음/);
assert.match(extractFunction(assessment, "startCuppingFinalsRange"), /!isActiveCalibrationMode_\(\).*assertKcrProcessOpenForEval_/s);
assert.match(extractFunction(assessment, "cuppingSubmitAll"), /!_cupping\.isCalibrationMode.*assertKcrProcessOpenForEval_/);

const commentModeContext = {};
vm.createContext(commentModeContext);
vm.runInContext(extractFunction(assessment, "kcrOverallCommentEnabled_"), commentModeContext);
assert.equal(commentModeContext.kcrOverallCommentEnabled_({ overallCommentEnabled:true }), true);
assert.equal(commentModeContext.kcrOverallCommentEnabled_({ overallCommentEnabled:false }), false);
assert.equal(commentModeContext.kcrOverallCommentEnabled_({}), true, "Old saved drafts must default to comment enabled");
const kcrCommentRenderSource = extractFunction(assessment, "renderCuppingAttrCard");
assert.match(kcrCommentRenderSource, /자동 생성 종합 코멘트 사용 여부/);
assert.match(kcrCommentRenderSource, /사용 안 함 · 직접 입력/);
assert.match(kcrCommentRenderSource, /Overall Comment \(직접 입력 · 최소 10자\)/);
const kcrCommentCard = { innerHTML:"" };
const kcrRenderContext = {
  _cupping:{currentIdx:0,currentAttr:"comment",cups:[{overallCommentEnabled:false,noteOverall:"직접 작성한 코멘트"}]},
  document:{querySelectorAll:()=>[],getElementById:(id)=>id === "cupping-attr-card" ? kcrCommentCard : null},
  kcrOverallCommentEnabled_:(cup)=>cup.overallCommentEnabled !== false,
  kcrCommentReferenceHtml_:()=>"<div>SUMMARY</div>",
  escHtml:(value)=>String(value || ""),
  setCommentWarning:()=>{},
};
vm.createContext(kcrRenderContext);
vm.runInContext(extractFunction(assessment, "normalizeKcrOverallCommentState_") + "\n" + kcrCommentRenderSource, kcrRenderContext);
kcrRenderContext.renderCuppingAttrCard();
assert.match(kcrCommentCard.innerHTML, /SUMMARY/);
assert.match(kcrCommentCard.innerHTML, /id="cupping-comment-input"/);
assert.match(kcrCommentCard.innerHTML, /직접 작성한 코멘트/);
assert.match(extractFunction(assessment, "kcrCommentReferenceHtml_"), /점수·강도·스마트태그/);
assert.doesNotMatch(extractFunction(assessment, "kcrCommentReferenceHtml_"), /slice\(0, 2\)/);
const kcrSubmitSource = extractFunction(assessment, "cuppingSubmitAll");
assert.match(kcrSubmitSource, /c\.overall, c\.noteOverall \|\| ''/);
assert.match(kcrSubmitSource, /자동 생성 사용 안 함 · 직접 입력/);
assert.match(kcrSubmitSource, /종합코멘트 사용여부/);
assert.match(rpc, /'종합코멘트 사용여부'/);
assert.match(assessment, /data-kcr-select-actions/);
assert.match(assessment, /data-kcr-mode="cal-station"/);
assert.doesNotMatch(assessment, /data-kcr-mode="cal-all"/);
assert.match(extractFunction(assessment, "adminRenderRunCards_"), /kcr-cal-station/);
assert.doesNotMatch(extractFunction(assessment, "adminRenderRunCards_"), /kcr-cal-all/);
assert.match(extractFunction(assessment, "loadTeamPanel"), /kcrCalibrationButtons/);

assert.doesNotMatch(assessment, /onclick="generateMobComment\(\)"/);
assert.match(assessment, /MOB 전체 종합 코멘트 \(심사위원 직접 작성\)/);
assert.doesNotMatch(extractFunction(assessment, "renderMobCommentReference"), /slice\(0, 2\)/);
assert.match(extractFunction(assessment, "mobSmartTagGroupLabel_"), /주요 표현/);
assert.match(extractFunction(assessment, "mobSmartTagGroupLabel_"), /보완 표현/);
assert.match(assessment, /\.mob-smart-tag-group-label\{color:var\(--text-2\)\}/);
assert.match(extractFunction(assessment, "mobSmartTagSectionLabelHtml_"), /mob-smart-tag-group-label/);
assert.match(extractFunction(assessment, "mobTagButtonsHtml_"), /mobSmartTagSectionLabelHtml_\('주요 표현'\)/);
assert.doesNotMatch(extractFunction(assessment, "mobTagButtonsHtml_"), /smartTagGroupLabelHtml_\('주요 표현'\)/);
assert.doesNotMatch(extractFunction(assessment, "reviewCommentGeneratorCode_"), /KCR\|KBC\|KCAC\|MOB/);

process.stdout.write("Stage122 calibration-purpose and MOB manual-comment tests passed.\n");
