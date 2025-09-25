import { Router } from 'express';
import { OpenAI } from 'openai';
import { getEnv } from '../utils';

const router = Router();
const apiKey = getEnv('AZURE_OPENAI_API_KEY');
const endpoint = getEnv('AZURE_OPENAI_ENDPOINT');
const apiVersion = getEnv('AZURE_OPENAI_API_VERSION') || '2023-05-15';
const deploymentName = getEnv('AZURE_OPENAI_MODEL_NAME');

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey,
  baseURL: `${endpoint}/openai/deployments/${deploymentName}`,
  defaultQuery: { 'api-version': apiVersion },
  defaultHeaders: { 'api-key': apiKey }
});

router.post('/', async (req, res) => {
  try {
    const { citations } = req.body;
    
    if (!citations || !Array.isArray(citations) || citations.length === 0) {
      return res.status(400).json({ error: 'Invalid citations data' });
    }

    // No need to beautify if there's only one or no citations
    if (citations.length <= 1) {
      return res.json(citations);
    }

    // Create a prompt for OpenAI
    const prompt = `
    Please format the following document citations into professional, academic-style references. 
    For each citation, provide:
    1. A clear, concise title
    2. A well-formatted preview of the content (max 100 words)
    3. A formal citation in a consistent style
    
    Here are the citations to format:
    ${JSON.stringify(citations, null, 2)}
    
    Return only valid JSON with the same structure as the input, but with improved "displayTitle", "preview" fields,
    and add a new "formattedReference" field with the professionally formatted citation.
    `;

    // Call OpenAI
    const response = await openai.chat.completions.create({
      model: deploymentName,
      messages: [
        {
          role: 'system',
          content: 'You are a citation formatting expert. Return only valid JSON.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      temperature: 0.1,
      max_tokens: 2000,
      top_p: 1,
      frequency_penalty: 0,
      presence_penalty: 0
    });

    // Extract the response and parse as JSON
    const completion = response.choices[0].message.content;
    let formattedCitations;
    
    try {
      // Try to parse the response as JSON
      formattedCitations = JSON.parse(completion);
      
      // Ensure we have an array
      if (!Array.isArray(formattedCitations)) {
        // If we got an object with a citations property, use that
        if (formattedCitations && Array.isArray(formattedCitations.citations)) {
          formattedCitations = formattedCitations.citations;
        } else {
          throw new Error('Response is not an array');
        }
      }
      
      res.json(formattedCitations);
    } catch (error) {
      console.error('Failed to parse OpenAI response:', error);
      res.json(citations); // Return original citations on error
    }
  } catch (error) {
    console.error('Error in beautify-citations route:', error);
    res.status(500).json({ error: 'Failed to process citations' });
  }
});

export default router;
