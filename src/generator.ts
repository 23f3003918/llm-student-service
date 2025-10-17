import Anthropic from '@anthropic-ai/sdk';
import { DeploymentRequest, GeneratedCode } from './types';
import dotenv from 'dotenv';

dotenv.config();

console.log('ANTHROPIC_API_KEY loaded:', process.env.ANTHROPIC_API_KEY ? 'YES' : 'NO');
console.log('Key starts with:', process.env.ANTHROPIC_API_KEY?.substring(0, 15));

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
});

export async function generateApp(request: DeploymentRequest): Promise<GeneratedCode> {
  const html = await generateHTML(request);
  const readme = await generateREADME(request, html);
  
  return { html, readme };
}

async function generateHTML(request: DeploymentRequest): Promise<string> {
  if (request.round === 1) {
    return generateNewHTML(request);
  } else {
    return modifyExistingHTML(request);
  }
}

async function generateNewHTML(request: DeploymentRequest): Promise<string> {
  const attachmentInfo = request.attachments?.length 
    ? `\n\nAttachments provided:\n${request.attachments.map(a => `- ${a.name}`).join('\n')}\nAccess them using the data URIs in the code.`
    : '';

  const prompt = `Create a complete, working single-file HTML application that:

${request.brief}

Requirements:
- Must be a single HTML file with inline CSS and JavaScript
- Include all necessary libraries from CDN (jsdelivr or cdnjs)
- Must satisfy these checks:
${request.checks.map(c => `  - ${c}`).join('\n')}
${attachmentInfo}

${request.attachments?.length ? `\nAttachment data URIs:\n${request.attachments.map(a => `// ${a.name}\nconst ${a.name.replace(/[^a-zA-Z0-9]/g, '_')} = "${a.url}";`).join('\n')}` : ''}

Output ONLY the complete HTML code, no explanations or markdown.`;

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content: prompt
    }]
  });

  const content = message.content[0];
  if (content.type !== 'text') {
    throw new Error('Unexpected response type');
  }

  let html = content.text.trim();
  
  // Remove markdown code blocks if present
  html = html.replace(/^```html\n?/i, '').replace(/\n?```$/i, '');
  
  return html;
}

async function modifyExistingHTML(request: DeploymentRequest): Promise<string> {
  // Fetch existing code from GitHub
  const existingCode = await fetchExistingCode(request.task);
  
  const attachmentInfo = request.attachments?.length 
    ? `\n\nNew attachments provided:\n${request.attachments.map(a => `- ${a.name}`).join('\n')}`
    : '';

  const prompt = `Modify this existing HTML application:

EXISTING CODE:
\`\`\`html
${existingCode}
\`\`\`

NEW REQUIREMENTS:
${request.brief}

Must satisfy these checks:
${request.checks.map(c => `  - ${c}`).join('\n')}
${attachmentInfo}

${request.attachments?.length ? `\nNew attachment data URIs:\n${request.attachments.map(a => `// ${a.name}\nconst ${a.name.replace(/[^a-zA-Z0-9]/g, '_')} = "${a.url}";`).join('\n')}` : ''}

Modify the code to meet the new requirements while keeping existing functionality intact where it doesn't conflict.

Output ONLY the complete modified HTML code, no explanations.`;

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content: prompt
    }]
  });

  const content = message.content[0];
  if (content.type !== 'text') {
    throw new Error('Unexpected response type');
  }

  let html = content.text.trim();
  html = html.replace(/^```html\n?/i, '').replace(/\n?```$/i, '');
  
  return html;
}

async function fetchExistingCode(task: string): Promise<string> {
  const { Octokit } = await import('@octokit/rest');
  const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  const username = process.env.GITHUB_USERNAME!;

  // Find the repo
  const { data: repos } = await octokit.repos.listForAuthenticatedUser({
    sort: 'created',
    direction: 'desc',
    per_page: 100
  });

  const repo = repos.find(r => r.name.startsWith(task));
  if (!repo) {
    throw new Error(`No repository found for task: ${task}`);
  }

  // Fetch index.html
  const { data: file } = await octokit.repos.getContent({
    owner: username,
    repo: repo.name,
    path: 'index.html'
  });

  if (Array.isArray(file) || file.type !== 'file') {
    throw new Error('index.html not found');
  }

  return Buffer.from(file.content, 'base64').toString('utf-8');
}

async function generateREADME(request: DeploymentRequest, html: string): Promise<string> {
  const prompt = `Create a professional README.md for this project:

Task: ${request.task}
Round: ${request.round}
Brief: ${request.brief}

The application code:
\`\`\`html
${html.slice(0, 1000)}...
\`\`\`

Create a README with:
1. Project title and brief description
2. Features (based on the brief)
3. Setup instructions (how to use)
4. Code explanation (brief technical overview)
5. License (MIT)

Keep it concise and professional.`;

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1500,
    messages: [{
      role: 'user',
      content: prompt
    }]
  });

  const content = message.content[0];
  if (content.type !== 'text') {
    throw new Error('Unexpected response type');
  }

  return content.text.trim();
}