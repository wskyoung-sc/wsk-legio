// 주회 보고서 사진 → JSON (Claude API, 비전)
import Anthropic from "@anthropic-ai/sdk";

export const OCR_MODEL = "claude-opus-5-5";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["no", "date", "groups", "acct"],
  properties: {
    no: { type: ["integer", "null"] },
    date: { type: ["string", "null"], description: "YYYY-MM-DD" },
    groups: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["group", "member", "activities"],
        properties: {
          group: { type: ["integer", "null"] },
          member: { type: "string" },
          activities: {
            type: "array",
            items: {
              type: "object", additionalProperties: false,
              required: ["name", "count", "uncertain"],
              properties: { name: { type: "string" }, count: { type: ["integer", "null"] }, uncertain: { type: "boolean" } },
            },
          },
        },
      },
    },
    acct: {
      type: "object", additionalProperties: false,
      required: ["carry", "offering", "expenses", "balance"],
      properties: {
        carry: { type: ["integer", "null"] },
        offering: { type: ["integer", "null"] },
        expenses: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "amount"],
          properties: { label: { type: "string" }, amount: { type: ["integer", "null"] } } } },
        balance: { type: ["integer", "null"] },
      },
    },
    absent: { type: "array", items: { type: "string" }, description: "결석자로 적힌 단원" },
  },
};

export function buildPrompt({ presidiumName, members, items }) {
  return `다음 이미지는 가톨릭 레지오 마리애 쁘레시디움 "${presidiumName}"의 주회 회의록 사진이다. 손글씨다.

할 일:
1) "13. 활동 보고": 조(1조, 2조…)마다 단원 이름과 배당된 활동, 결과란을 읽는다.
   - 활동 칸은 세로로 읽는다. 왼쪽 열을 위에서 아래로 다 읽고 다음 열로 넘어간다.
   - 결과란에 적힌 활동도 같은 단원의 activities에 넣는다(별도 메모로 빼지 않는다).
   - 비어 있는 조는 뺀다. 줄로 지운 항목은 뺀다.
2) "12. 회계 보고": 이월금, 비밀헌금(수입), 지출 항목과 금액, 잔액을 읽는다.
3) 회차(제○○○○차)와 날짜가 보이면 읽는다. 결석자가 적혀 있으면 absent에 넣는다.

단원 명단(이 이름에 맞춰 읽고 "이름 세례명"으로 적는다): ${members.join(", ")}
활동 항목 이름(이 이름으로 맞춘다. 성체조배는 성체, "평미"는 평일미사): ${items.join(", ")}
목록에 없는 활동은 보이는 대로 짧게 적는다.
확실하지 않은 글자나 숫자는 uncertain:true로 표시하고, 단원 이름이 불확실하면 이름 뒤에 "?"를 붙인다.
지어내지 않는다. 안 보이는 값은 null. 활동 순서는 위 읽는 순서 그대로.`;
}

/** images: [{ data: base64, mediaType }] */
export async function readReportPhotos({ apiKey, images, presidiumName, members, items }) {
  const client = new Anthropic({ apiKey });
  const content = [
    ...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } })),
    { type: "text", text: buildPrompt({ presidiumName, members, items }) },
  ];
  const stream = client.beta.messages.stream({
    model: OCR_MODEL,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("사진 인식 요청이 거절됐어요. 다른 사진으로 다시 시도해 주세요.");
  if (msg.stop_reason === "max_tokens") throw new Error("결과가 너무 길어 잘렸어요. 사진을 나눠서 올려 주세요.");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { result: JSON.parse(text), model: msg.model, usage: msg.usage };
}
