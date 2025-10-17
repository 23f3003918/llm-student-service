import express from 'express';
import dotenv from 'dotenv';
import { DeploymentRequest, DeploymentResponse } from './types';
import { generateApp } from './generator';
import { createAndDeployRepo } from './github';
import { notifyEvaluator, retryWithBackoff } from './utils';

dotenv.config();

const app = express();
app.use(express.json({ limit: '50mb' }));

const PORT = process.env.PORT || 3000;
const STUDENT_SECRET = process.env.STUDENT_SECRET;

// Store processed nonces to prevent duplicate requests
const processedNonces = new Set<string>();

app.post('/api/deploy', async (req, res) => {
  try {
    const request: DeploymentRequest = req.body;
    
    // Verify secret
    if (request.secret !== STUDENT_SECRET) {
      return res.status(401).json({ error: 'Invalid secret' });
    }

    // Check for duplicate nonce
    if (processedNonces.has(request.nonce)) {
      return res.status(400).json({ error: 'Duplicate request - nonce already processed' });
    }

    // Mark nonce as processed
    processedNonces.add(request.nonce);

    // Send 200 immediately
    res.status(200).json({ status: 'accepted', message: 'Processing deployment' });

    // Process asynchronously
    processDeployment(request).catch(err => {
      console.error('Deployment failed:', err);
    });

  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

async function processDeployment(request: DeploymentRequest) {
  try {
    console.log(`Processing task: ${request.task}, round: ${request.round}`);

    // Generate app code using LLM
    const code = await generateApp(request);
    console.log('✓ Code generated');

    // Create repo and deploy
    const deployment = await createAndDeployRepo(request, code);
    console.log('✓ Repo created and deployed');

    // Wait for GitHub Pages to be ready
    await new Promise(resolve => setTimeout(resolve, 45000)); // 45 seconds

    // Notify evaluator
    const response: DeploymentResponse = {
      email: request.email,
      task: request.task,
      round: request.round,
      nonce: request.nonce,
      repo_url: deployment.repoUrl,
      commit_sha: deployment.commitSha,
      pages_url: deployment.pagesUrl
    };

    await retryWithBackoff(
      () => notifyEvaluator(request.evaluation_url, response),
      5 // max retries
    );

    console.log('✓ Evaluator notified');
  } catch (error) {
    console.error('Deployment error:', error);
    throw error;
  }
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`Student service running on port ${PORT}`);
});