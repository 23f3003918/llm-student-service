export interface Attachment {
  name: string;
  url: string; // data URI
}

export interface DeploymentRequest {
  email: string;
  secret: string;
  task: string;
  round: number;
  nonce: string;
  brief: string;
  checks: string[];
  evaluation_url: string;
  attachments?: Attachment[];
}

export interface DeploymentResponse {
  email: string;
  task: string;
  round: number;
  nonce: string;
  repo_url: string;
  commit_sha: string;
  pages_url: string;
}

export interface GeneratedCode {
  html: string;
  readme: string;
}

export interface GitHubDeployment {
  repoUrl: string;
  commitSha: string;
  pagesUrl: string;
}