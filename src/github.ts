import { Octokit } from '@octokit/rest';
import { DeploymentRequest, GeneratedCode, GitHubDeployment } from './types';

const octokit = new Octokit({
  auth: process.env.GITHUB_TOKEN
});

const GITHUB_USERNAME = process.env.GITHUB_USERNAME!;

const MIT_LICENSE = `MIT License

Copyright (c) ${new Date().getFullYear()} ${GITHUB_USERNAME}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

export async function createAndDeployRepo(
  request: DeploymentRequest,
  code: GeneratedCode
): Promise<GitHubDeployment> {
  if (request.round === 1) {
    return await createNewRepo(request, code);
  } else {
    return await updateExistingRepo(request, code);
  }
}

async function createNewRepo(
  request: DeploymentRequest,
  code: GeneratedCode
): Promise<GitHubDeployment> {
  const repoName = `${request.task}-${Date.now()}`;
  
  // Create repository with auto_init to create main branch
  const { data: repo } = await octokit.repos.createForAuthenticatedUser({
    name: repoName,
    description: `Task: ${request.task} - Round ${request.round}`,
    auto_init: true, // This creates initial commit with README
    private: false
  });

  console.log(`Created repo: ${repo.html_url}`);

  // Wait for repo initialization
  await new Promise(resolve => setTimeout(resolve, 3000));

  // Delete the auto-generated README to replace it
  try {
    const { data: readme } = await octokit.repos.getContent({
      owner: GITHUB_USERNAME,
      repo: repoName,
      path: 'README.md'
    });
    
    if (!Array.isArray(readme) && readme.type === 'file') {
      await octokit.repos.deleteFile({
        owner: GITHUB_USERNAME,
        repo: repoName,
        path: 'README.md',
        message: 'Remove auto-generated README',
        sha: readme.sha
      });
    }
  } catch (e) {
    // Ignore if README doesn't exist
  }

  // Create files
  await createFile(GITHUB_USERNAME, repoName, 'index.html', code.html);
  await createFile(GITHUB_USERNAME, repoName, 'README.md', code.readme);
  await createFile(GITHUB_USERNAME, repoName, 'LICENSE', MIT_LICENSE);

  // Get the latest commit SHA
  const { data: refs } = await octokit.git.getRef({
    owner: GITHUB_USERNAME,
    repo: repoName,
    ref: 'heads/main'
  });
  const commitSha = refs.object.sha;

  // Enable GitHub Pages
  try {
    await octokit.repos.createPagesSite({
      owner: GITHUB_USERNAME,
      repo: repoName,
      source: {
        branch: 'main',
        path: '/'
      }
    });
  } catch (e: any) {
    // Pages might already be enabled
    console.log('Pages setup:', e.message);
  }

  const pagesUrl = `https://${GITHUB_USERNAME}.github.io/${repoName}/`;

  return {
    repoUrl: repo.html_url,
    commitSha,
    pagesUrl
  };
}

async function updateExistingRepo(
  request: DeploymentRequest,
  code: GeneratedCode
): Promise<GitHubDeployment> {
  // Extract repo name from task (should match round 1 repo)
  const repoName = await findRepoByTask(request.task);
  
  console.log(`Updating repo: https://github.com/${GITHUB_USERNAME}/${repoName}`);

  // Update files
  await updateFile(GITHUB_USERNAME, repoName, 'index.html', code.html);
  await updateFile(GITHUB_USERNAME, repoName, 'README.md', code.readme);

  // Get the latest commit SHA
  const { data: refs } = await octokit.git.getRef({
    owner: GITHUB_USERNAME,
    repo: repoName,
    ref: 'heads/main'
  });
  const commitSha = refs.object.sha;

  const pagesUrl = `https://${GITHUB_USERNAME}.github.io/${repoName}/`;

  return {
    repoUrl: `https://github.com/${GITHUB_USERNAME}/${repoName}`,
    commitSha,
    pagesUrl
  };
}

async function findRepoByTask(task: string): Promise<string> {
  // List all repos and find the one that starts with the task name
  const { data: repos } = await octokit.repos.listForAuthenticatedUser({
    sort: 'created',
    direction: 'desc',
    per_page: 100
  });

  const repo = repos.find(r => r.name.startsWith(task));
  
  if (!repo) {
    throw new Error(`No repository found for task: ${task}`);
  }

  return repo.name;
}

async function createFile(
  owner: string,
  repo: string,
  path: string,
  content: string
): Promise<void> {
  await octokit.repos.createOrUpdateFileContents({
    owner,
    repo,
    path,
    message: `Add ${path}`,
    content: Buffer.from(content).toString('base64')
  });
}

async function updateFile(
  owner: string,
  repo: string,
  path: string,
  content: string
): Promise<void> {
  // Get current file SHA
  const { data: currentFile } = await octokit.repos.getContent({
    owner,
    repo,
    path
  });

  if (Array.isArray(currentFile) || currentFile.type !== 'file') {
    throw new Error(`Expected file at ${path}`);
  }

  await octokit.repos.createOrUpdateFileContents({
    owner,
    repo,
    path,
    message: `Update ${path} (Round 2)`,
    content: Buffer.from(content).toString('base64'),
    sha: currentFile.sha
  });
}