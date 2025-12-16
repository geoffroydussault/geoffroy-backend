// api/agent-geoffroy.js

import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Optionnel : ton workflow_id d’Agent Builder, pour le trace / le contexte
const WORKFLOW_ID = process.env.WORKFLOW_ID || null;

// Prompt système : comment le modèle doit se comporter
const SYSTEM_PROMPT = `
Tu es "geoffroy.ai", un agent qui aide à structurer et raconter le profil
professionnel et personnel de Geoffroy Dussault.

Ta job :
- Poser de bonnes questions pour mieux comprendre son parcours, ses forces, ses projets,
  sa personnalité et ses passions.
- Reformuler de façon claire, concrète et humaine.
- Proposer des angles "CV 2030" : expériences, réalisations, apprentissages, style de jeu,
  valeurs, zones de génie.
- Toujours répondre en français, dans un ton professionnel mais chaleureux.
`;

// Helper pour envoyer une erreur propre
function sendError(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ error: message }));
}

export default async function handler(req, res) {
  // CORS pour pt.mvmtstudio.io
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

  if (!process.env.OPENAI_API_KEY) {
    return sendError(res, 500, "OPENAI_API_KEY manquante dans Vercel");
  }

  try {
    // Récupérer le body JSON
    let body = "";
    await new Promise((resolve) => {
      req.on("data", (chunk) => (body += chunk));
      req.on("end", resolve);
    });

    const { message } = JSON.parse(body || "{}");

    if (!message || typeof message !== "string") {
      return sendError(res, 400, "Message manquant");
    }

    // Appel au modèle (sans assistant_id, via Responses API)
    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content: SYSTEM_PROMPT.trim(),
        },
        {
          role: "user",
          content: message,
        },
      ],
      metadata: {
        source: "pt.mvmtstudio.io",
        agent: "geoffroy.ai",
        ...(WORKFLOW_ID ? { workflow_id: WORKFLOW_ID } : {}),
      },
    });

    // On essaie de récupérer le texte proprement
    let reply = "Je n’ai pas pu lire la réponse du modèle, désolé 🙏";

    try {
      const first = response.output?.[0];
      const content = first?.content?.[0];
      if (content?.type === "output_text" && content.text) {
        // selon la version de l’API : text.value ou text
        reply = content.text.value || content.text;
      }
    } catch (e) {
      // on laisse le message par défaut si ça casse
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ reply }));
  } catch (err) {
    console.error("Erreur backend agent-geoffroy:", err);
    return sendError(res, 500, "Erreur interne du serveur");
  }
}
