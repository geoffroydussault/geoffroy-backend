// api/agent-geoffroy.js

import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// 👉 À remplir dans Vercel > Settings > Environment Variables
//    ASSISTANT_ID = asst_xxx...
//    WORKFLOW_ID  = wf_xxx... (optionnel mais recommandé pour le trace)
const ASSISTANT_ID = process.env.ASSISTANT_ID;
const WORKFLOW_ID = process.env.WORKFLOW_ID || null;

// Petite aide pour renvoyer une erreur propre
function sendError(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ error: message }));
}

export default async function handler(req, res) {
  // CORS basique pour pt.mvmtstudio.io
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    return sendError(res, 405, "Method not allowed");
  }

  try {
    // Body JSON envoyé par ton widget
    let body = "";
    await new Promise((resolve) => {
      req.on("data", (chunk) => (body += chunk));
      req.on("end", resolve);
    });

    const { message, threadId } = JSON.parse(body || "{}");

    if (!message || typeof message !== "string") {
      return sendError(res, 400, "Message manquant");
    }
    if (!ASSISTANT_ID) {
      return sendError(
        res,
        500,
        "ASSISTANT_ID non défini (ajoute la variable d'environnement dans Vercel)"
      );
    }

    // 1) Thread
    let thread;
    if (threadId) {
      thread = { id: threadId };
    } else {
      thread = await client.beta.threads.create();
    }

    // 2) Ajouter le message utilisateur
    await client.beta.threads.messages.create(thread.id, {
      role: "user",
      content: message,
    });

    // 3) Lancer le run de l’assistant
    let run = await client.beta.threads.runs.create(thread.id, {
      assistant_id: ASSISTANT_ID,
      // On ajoute ici ton workflow_id pour garder le lien avec Agent Builder
      metadata: {
        __trace_source__: "agent-builder",
        ...(WORKFLOW_ID ? { workflow_id: WORKFLOW_ID } : {}),
      },
    });

    // 4) Poll jusqu’à ce que ce soit terminé
    while (run.status === "queued" || run.status === "in_progress") {
      await new Promise((r) => setTimeout(r, 900));
      run = await client.beta.threads.runs.retrieve(thread.id, run.id);
    }

    if (run.status !== "completed") {
      return sendError(res, 500, `Run non terminé (status: ${run.status})`);
    }

    // 5) Aller chercher la dernière réponse de l’assistant
    const messages = await client.beta.threads.messages.list(thread.id, {
      order: "desc",
      limit: 5,
    });

    const assistantMsg = messages.data.find((m) => m.role === "assistant");
    const reply =
      assistantMsg?.content?.[0]?.type === "text"
        ? assistantMsg.content[0].text.value
        : "Je n’ai pas pu générer de réponse textuelle, désolé 🙏";

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ reply, threadId: thread.id }));
  } catch (err) {
    console.error("Erreur backend agent-geoffroy:", err);
    return sendError(res, 500, "Erreur interne du serveur");
  }
}
