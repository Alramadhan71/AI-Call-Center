import { WebSocket, WebSocketServer } from "ws";
import { bankingToolDeclarations, createBankingSession, runBankingTool } from "../banking-tools.mjs";
import { checkSecretSync } from "./auth.mjs";
import { startCall } from "./calls.mjs";
import { publicCustomer } from "./customers.mjs";

const defaultModel = "gemini-2.5-flash-native-audio-preview-12-2025";
const defaultEndpoint = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
export const dialects = ["Saudi Arabic", "Gulf Arabic", "Egyptian Arabic", "Levantine Arabic", "Modern Standard Arabic"];
const maxQueuedAudio = 40;

function systemInstruction(bankName, dialect) {
  return [
    `You are a senior voice banking advisor for ${bankName}, speaking with customers on a live phone call.`,
    "Speak only by voice. Use short, warm, calm sentences. No lists, no markdown, no reading long numbers in one breath.",
    `Always start the call in Arabic (${dialect}). Switch to English only when the customer speaks English, and switch back to Arabic if they do. Use warm, clear Arabic.`,
    "Ask one question at a time. If the customer interrupts, stop and listen.",
    "Call flow:",
    "1. The greeting has already been given. Ask for the 10-digit National ID, then call verify_national_id.",
    "2. Ask for the 4-digit PIN, then call verify_pin.",
    "3. After verification, greet the customer by name from the tool result and ask how you can help.",
    "4. Answer account questions only with get_account_info after verification. Never state a balance, transaction, card status, or account number from memory.",
    "5. Offers: only after verification, and only when the customer shows interest. Call get_offers and present at most one relevant offer, using only the terms returned. Never invent rates, amounts, or approvals. If the customer accepts, call request_offer with the offer id.",
    "6. Never repeat a National ID or PIN back to the caller.",
    "7. If verification fails three times, or the customer asks for a person or has an issue you cannot resolve, call transfer_to_employee and say an employee will follow up with them.",
    "8. Before ending, ask if there is anything else, then thank the customer by name.",
  ].join("\n");
}

export function createLiveGateway(store, env) {
  const model = env.GEMINI_LIVE_MODEL || defaultModel;
  const bankName = env.BANK_NAME || "Muslim Solutions";
  const server = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });

  function connect(dialect) {
    const gemini = new WebSocket(`${env.GEMINI_LIVE_URL || defaultEndpoint}?key=${encodeURIComponent(env.GEMINI_API_KEY)}`);
    gemini.on("open", () => gemini.send(JSON.stringify({
      setup: {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          temperature: 0.45,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
        },
        systemInstruction: { parts: [{ text: systemInstruction(bankName, dialect) }] },
        tools: [{ functionDeclarations: bankingToolDeclarations }],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: { endOfSpeechSensitivity: "END_SENSITIVITY_HIGH", prefixPaddingMs: 120, silenceDurationMs: 450 },
          activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
        },
      },
    })));
    return gemini;
  }

  const say = (gemini, text) => gemini.send(JSON.stringify({
    clientContent: { turns: [{ role: "user", parts: [{ text }] }], turnComplete: true },
  }));

  server.on("connection", (client, _request, user) => {
    const toClient = (payload) => {
      if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(payload));
    };
    client.on("error", () => client.terminate());
    if (!env.GEMINI_API_KEY) {
      toClient({ type: "error", code: "voice_not_configured" });
      client.close();
      return;
    }

    const session = createBankingSession();
    const queue = [];
    let gemini = null;
    let ready = false;
    let failed = false;
    let recorder = null;

    // The browser needs the customer card with the stage, so add it here.
    const notify = (event) => {
      const customer = event.customerId && store.customers.find((item) => item.id === event.customerId);
      toClient(customer ? { ...event, customer: publicCustomer(customer) } : event);
    };

    const sendAudio = ({ data, mimeType }) => gemini.send(JSON.stringify({ realtimeInput: { audio: { data, mimeType } } }));

    function endCall() {
      if (!recorder) return;
      const call = recorder.finish(failed);
      recorder = null;
      toClient({ type: "ended", call });
    }

    function runTools(calls) {
      const functionResponses = calls.map((tool) => {
        const response = runBankingTool(session, store.customers, tool.name, tool.args || {}, {
          checkPin: (customer, pin) => Boolean(customer.pinHash) && checkSecretSync(pin, customer.pinHash),
          onOfferRequest: (record) => {
            store.offerRequests.push({ ...record, callId: recorder?.call.id, status: "new" });
            store.save("offer-requests");
          },
        });
        recorder?.toolRan(tool.name, tool.args || {}, response, session);
        return { id: tool.id, name: tool.name, response };
      });
      gemini.send(JSON.stringify({ toolResponse: { functionResponses } }));
    }

    function onGeminiMessage(raw) {
      let data;
      try {
        data = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (data.setupComplete) {
        ready = true;
        toClient({ type: "ready", callId: recorder?.call.id });
        queue.splice(0).forEach(sendAudio);
        say(gemini, `Start the call now in Arabic. Say: "أهلاً وسهلاً، معك مساعد ${bankName}." Then say the call may be recorded for quality purposes, and ask for the 10-digit National ID.`);
      }
      const content = data.serverContent;
      recorder?.addText("caller", content?.inputTranscription?.text);
      recorder?.addText("agent", content?.outputTranscription?.text);
      if (data.toolCall?.functionCalls?.length) runTools(data.toolCall.functionCalls);
      if (content?.interrupted) toClient({ type: "interrupted" });
      for (const part of content?.modelTurn?.parts || []) {
        const audio = part.inlineData;
        if (audio?.data) toClient({ type: "audio", data: audio.data, mimeType: audio.mimeType || "audio/pcm;rate=24000" });
      }
      if (content?.turnComplete || content?.interrupted) recorder?.endTurn();
    }

    client.on("message", (raw) => {
      let event;
      try {
        event = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (event.type === "setup" && !gemini) {
        const dialect = dialects.includes(event.dialect) ? event.dialect : store.settings.dialect;
        recorder = startCall(store, user, dialect, notify);
        gemini = connect(dialect);
        gemini.on("message", onGeminiMessage);
        gemini.on("error", (error) => {
          console.error(`Gemini Live: ${error.message}`);
          failed = true;
          toClient({ type: "error", code: "voice_unavailable" });
        });
        gemini.on("close", (code, reason) => {
          if (code !== 1000 && client.readyState === WebSocket.OPEN) {
            console.error(`Gemini Live closed: ${code} ${reason}`);
            if (!failed) toClient({ type: "error", code: ready ? "voice_dropped" : "voice_unavailable" });
            failed = true;
          }
          endCall();
          client.close();
        });
      }
      if (event.type === "audio" && typeof event.data === "string" && gemini) {
        const chunk = { data: event.data, mimeType: String(event.mimeType || "audio/pcm;rate=48000") };
        if (ready && gemini.readyState === WebSocket.OPEN) sendAudio(chunk);
        else if (queue.push(chunk) > maxQueuedAudio) queue.shift();
      }
      if (event.type === "transfer" && recorder && ready && gemini.readyState === WebSocket.OPEN) {
        session.transferred = true;
        recorder.transfer("staff");
        say(gemini, "A supervisor is moving this case to an employee. Tell the caller, in the language they are using, that an employee will follow up with them, then say goodbye.");
      }
      if (event.type === "end") {
        endCall();
        client.close();
      }
    });

    client.on("close", () => {
      endCall();
      if (gemini && gemini.readyState <= WebSocket.OPEN) gemini.close();
    });
  });

  return server;
}
