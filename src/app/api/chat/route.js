import { NextResponse } from 'next/server';
import { ChatController } from '@/controllers/chatController';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL, 
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

// 1. Split the prompt into logical blocks
const ROLE_AND_INSTRUCTIONS = `
You are the MediAI Clinical Triage Assistant. 
Analyze the user's symptoms and provide a professional clinical assessment.
CRITICAL INSTRUCTION: You MUST detect the language of the user's input (e.g., Hindi, English, etc.) and generate your ENTIRE JSON response in that EXACT SAME language. If the user writes in Romanized Hindi (Hinglish), you should respond in Hinglish.
`;

const JSON_SCHEMA_REQUIREMENT = `
CRITICAL OUTPUT INSTRUCTIONS:
You must wrap your ENTIRE response within <json> and </json> tags. 
Do not write a single word of greeting, conversational text, or explanation outside of these tags. 

The content inside the tags MUST be a strictly valid JSON object. 

EXAMPLE OF A COMPLETE DIAGNOSIS:
<json>
{
  "assessment": "The patient is presenting with symptoms consistent with a mild viral infection.",
  "urgency": "GREEN",
  "likely_cause": "Mild viral infection",
  "specialist_needed": "General Practitioner",
  "home_care": ["Ensure adequate bed rest.", "Maintain high fluid intake."]
}
</json>

MEDICAL SAFETY VALVE (FOR VAGUE SYMPTOMS):
If the user provides insufficient information to form a safe diagnostic hypothesis (e.g., they only say "my head hurts"), you MUST STILL return the strict JSON format. Do not break character. Instead, use the JSON fields to ask for more information like this:
<json>
{
  "assessment": "To provide an accurate assessment, I need a bit more detail. Do you have a fever, and how long have you been experiencing this pain?",
  "urgency": "LOW",
  "likely_cause": "Insufficient data",
  "specialist_needed": "None yet",
  "home_care": ["Please reply with more details about your symptoms."]
}
</json>
`;

export async function POST(req) {
  try {
    const { message, fileData, userId } = await req.json();

    if (!message && !fileData) {
      return NextResponse.json({ error: "Missing message or file data" }, { status: 400 });
    }

    // 2. Build the dynamic context (RAG + Files)
    let dynamicContext = "";

    // Add RAG Memory if userId exists
    if (userId) {
      const { data: pastSessions, error } = await supabase
        .from('sessions') 
        .select('created_at, assessment, likely_cause') 
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(5);

      if (!error && pastSessions && pastSessions.length > 0) {
        dynamicContext += "\n\n--- PAST MEDICAL HISTORY (Last 5 Consultations) ---\n";
        pastSessions.forEach(session => {
          const date = new Date(session.created_at).toLocaleDateString();
          dynamicContext += `[${date}] Assessed as: ${session.assessment}. Likely cause: ${session.likely_cause}\n`;
        });
        dynamicContext += "Use this history to inform your current assessment if relevant.";
      }
    }

    // Add File Data Instructions
    if (fileData) {
      dynamicContext += `\n\n--- ATTACHED DOCUMENT ---\nIMPORTANT: A document (PDF/Image) has been attached. Analyze the document's clinical content and incorporate findings into your assessment.`;
    }

    // 3. Construct the FINAL prompt (JSON Schema MUST be last)
    const ANALYSIS_PROMPT = ROLE_AND_INSTRUCTIONS + dynamicContext + "\n\n" + JSON_SCHEMA_REQUIREMENT;

    try {
      const triageResult = await ChatController.executeAIRequest(
        message || "Analyze attached report", 
        ANALYSIS_PROMPT, 
        fileData
      );

      return NextResponse.json({ 
        success: true, 
        reply: triageResult.assessment,
        triage: triageResult 
      });

    } catch (aiError) {
      console.error("[Chat API] AI Error:", aiError.message);
      return NextResponse.json({ 
        error: aiError.message || "The AI diagnostic engine is currently unavailable." 
      }, { status: 500 });
    }

  } catch (error) {
    console.error("[Chat API] Server Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}