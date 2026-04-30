import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY, 
});

export const ChatController = {
    async executeAIRequest(message, systemPrompt, fileData) {

        const messages = [
            { role: "user", content: message }
        ];

        try {
            const response = await anthropic.messages.create({
                model: 'claude-3-haiku-20240307',
                max_tokens: 1024,
                temperature: 0.3,
                system: systemPrompt,
                messages: messages,

                // THE MAGIC FIX: We define a "tool" that matches your exact JSON structure
                tools: [
                    {
                        name: "record_triage_assessment",
                        description: "Generates a structured clinical triage assessment in JSON format.",
                        input_schema: {
                            type: "object",
                            properties: {
                                assessment: {
                                    type: "string",
                                    description: "A professional, concise summary of the findings to be shown in the chat bubble. Keep it reassuring but clinical."
                                },
                                urgency: {
                                    type: "string",
                                    enum: ["LOW", "GREEN", "YELLOW", "RED", "CRITICAL"],
                                    description: "The priority level of the triage."
                                },
                                likely_cause: {
                                    type: "string",
                                    description: "The most probable medical condition or diagnostic hypothesis."
                                },
                                specialist_needed: {
                                    type: "string",
                                    description: "The recommended medical specialist."
                                },
                                home_care: {
                                    type: "array",
                                    items: { type: "string" },
                                    description: "Step-by-step patient care instructions."
                                }
                            },
                            required: ["assessment", "urgency", "likely_cause", "specialist_needed", "home_care"]
                        }
                    }
                ],
                // FORCE Claude to use this tool instead of talking
                tool_choice: { type: "tool", name: "record_triage_assessment" }
            });

            // Claude will return a 'tool_use' block containing the perfectly formatted JSON
            const toolUseBlock = response.content.find(block => block.type === 'tool_use');

            if (!toolUseBlock || !toolUseBlock.input) {
                throw new Error("Claude failed to generate the JSON assessment.");
            }

            // toolUseBlock.input is ALREADY a parsed JSON object! 
            // No Regex, no JSON.parse(), no string cleaning needed.
            return toolUseBlock.input;

        } catch (error) {
            console.error("Anthropic API execution failed:", error);
            throw error;
        }
    }
};