#!/usr/bin/env node

import { execSync } from "child_process";
import { createInterface } from "readline";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, resolve } from "path";
import { homedir, platform } from "os";

// Buffer all stdin lines upfront for piped input, or use interactive readline
let stdinLines = [];
let stdinIndex = 0;
let rl;

if (!process.stdin.isTTY) {
  const data = readFileSync(0, "utf-8");
  stdinLines = data.split("\n");
}

rl = createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });

const ask = (q) => {
  if (stdinLines.length > 0) {
    const answer = (stdinLines[stdinIndex++] || "").trim();
    process.stdout.write(q + answer + "\n");
    return Promise.resolve(answer);
  }
  return new Promise((r) => rl.question(q, r));
};

const CYAN = "\x1b[36m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

function log(msg) { console.log(msg); }
function step(n, msg) { log(`\n${CYAN}[${n}]${RESET} ${BOLD}${msg}${RESET}`); }
function success(msg) { log(`  ${GREEN}+${RESET} ${msg}`); }
function warn(msg) { log(`  ${YELLOW}!${RESET} ${msg}`); }
function fail(msg) { log(`  ${RED}x${RESET} ${msg}`); }

async function main() {
  log(`\n${BOLD}create-email-agent${RESET} ${DIM}v1.0.0${RESET}`);
  log(`Set up your own AI email agent with Claude Code.\n`);

  // ── Step 1: Check prerequisites ──
  step(1, "Checking prerequisites");

  // Node version
  const nodeVersion = process.version;
  const major = parseInt(nodeVersion.slice(1));
  if (major < 18) {
    fail(`Node.js 18+ required (you have ${nodeVersion})`);
    process.exit(1);
  }
  success(`Node.js ${nodeVersion}`);

  // npm
  try {
    execSync("npm --version", { stdio: "pipe" });
    success("npm available");
  } catch {
    fail("npm not found. Install Node.js from https://nodejs.org");
    process.exit(1);
  }

  // git
  try {
    execSync("git --version", { stdio: "pipe" });
    success("git available");
  } catch {
    fail("git not found. Install from https://git-scm.com");
    process.exit(1);
  }

  // Claude Code
  const claudeDir = join(homedir(), ".claude");
  if (existsSync(claudeDir)) {
    success("Claude Code detected (~/.claude exists)");
  } else {
    warn("~/.claude not found — install Claude Code from https://claude.ai/code");
    warn("Continuing anyway (config will be created)...");
    mkdirSync(claudeDir, { recursive: true });
  }

  // ── Step 2: Collect info ──
  step(2, "Your email agent setup");

  const gmailUser = await ask(`  Gmail address: `);
  log(`\n  ${DIM}You need a Gmail App Password (not your regular password).${RESET}`);
  log(`  ${DIM}Get one at: ${CYAN}https://myaccount.google.com/apppasswords${RESET}`);
  log(`  ${DIM}(You may need to enable 2-factor auth first)${RESET}\n`);
  const appPassword = await ask(`  Gmail App Password (16 chars): `);

  log(`\n  ${DIM}Your AI agent needs a name and identity.${RESET}`);
  log(`  ${DIM}Examples: "Atlas", "Echo", "Sage", or just "AI Assistant"${RESET}\n`);
  const aiName = await ask(`  AI agent name: `);
  const ownerName = await ask(`  Your name: `);
  const ownerInitials = await ask(`  Your initials (for signature): `);

  log(`\n  ${DIM}Give your AI some context about what you do.${RESET}`);
  log(`  ${DIM}Examples: "VP of Operations at Acme Corp", "Real estate investor"${RESET}\n`);
  const role = await ask(`  Your role (one line): `);

  // ── Step 3: Install Gmail MCP server ──
  step(3, "Installing Gmail MCP server");

  const mcpServersDir = join(claudeDir, "mcp-servers");
  mkdirSync(mcpServersDir, { recursive: true });

  const gmailServerDir = join(mcpServersDir, "gmail-mcp-server");

  if (existsSync(gmailServerDir)) {
    warn("gmail-mcp-server already exists, updating...");
    try {
      execSync("git pull", { cwd: gmailServerDir, stdio: "pipe" });
      success("Updated from git");
    } catch {
      warn("git pull failed — using existing version");
    }
  } else {
    log(`  Cloning gmail-mcp-server...`);
    execSync(
      `git clone https://github.com/andrewwvincent/gmail-mcp-server.git "${gmailServerDir}"`,
      { stdio: "pipe" }
    );
    success("Cloned");
  }

  log(`  Installing dependencies...`);
  execSync("npm install", { cwd: gmailServerDir, stdio: "pipe" });
  success("npm install done");

  log(`  Building...`);
  execSync("npm run build", { cwd: gmailServerDir, stdio: "pipe" });
  success("Build complete");

  // ── Step 4: Write MCP config ──
  step(4, "Configuring Claude Code");

  const mcpConfigPath = join(claudeDir, ".mcp.json");
  let mcpConfig = {};

  if (existsSync(mcpConfigPath)) {
    try {
      mcpConfig = JSON.parse(readFileSync(mcpConfigPath, "utf-8"));
      success("Found existing .mcp.json — merging");
    } catch {
      warn("Existing .mcp.json is invalid — backing up and creating new");
      writeFileSync(mcpConfigPath + ".bak", readFileSync(mcpConfigPath));
    }
  }

  if (!mcpConfig.mcpServers) mcpConfig.mcpServers = {};

  // Always backup before modifying
  if (existsSync(mcpConfigPath)) {
    const backupPath = mcpConfigPath + ".bak-" + Date.now();
    writeFileSync(backupPath, readFileSync(mcpConfigPath));
    success(`Backed up to ${backupPath}`);
  }

  const serverEntryPath = join(gmailServerDir, "dist", "index.js");

  if (mcpConfig.mcpServers.gmail) {
    const existingUser = mcpConfig.mcpServers.gmail.env?.GMAIL_USER || "unknown";
    warn(`Gmail MCP is already configured for ${existingUser}`);
    const overwrite = await ask(`  Overwrite existing config? (y/N): `);
    if (overwrite.toLowerCase() !== "y") {
      log(`\n  Keeping existing Gmail config. Skipping MCP setup.`);
      log(`  ${DIM}(Gmail MCP server is already installed and configured)${RESET}`);
      // Skip to CLAUDE.md generation
      step(5, "Generating CLAUDE.md");
      await generateAndWriteClaudeMd(aiName, ownerName, ownerInitials, gmailUser, role);
      printDone(aiName);
      rl.close();
      return;
    }
  }

  mcpConfig.mcpServers.gmail = {
    command: "node",
    args: [serverEntryPath],
    env: {
      GMAIL_USER: gmailUser,
      GMAIL_APP_PASSWORD: appPassword,
      GMAIL_DISPLAY_NAME: `${aiName} (for ${ownerInitials})`,
    },
  };

  writeFileSync(mcpConfigPath, JSON.stringify(mcpConfig, null, 2));
  success(`Wrote ${mcpConfigPath}`);

  // ── Step 5: Generate CLAUDE.md ──
  step(5, "Generating CLAUDE.md");
  await generateAndWriteClaudeMd(aiName, ownerName, ownerInitials, gmailUser, role);
  printDone(aiName);

  rl.close();
}

async function generateAndWriteClaudeMd(aiName, ownerName, initials, email, role) {
  const claudeMdPath = join(process.cwd(), "CLAUDE.md");

  if (existsSync(claudeMdPath)) {
    const overwrite = await ask(`  CLAUDE.md already exists. Overwrite? (y/N): `);
    if (overwrite.toLowerCase() !== "y") {
      warn("Skipping CLAUDE.md — keeping existing file");
      const templatePath = join(process.cwd(), "CLAUDE.template.md");
      writeFileSync(templatePath, generateClaudeMd(aiName, ownerName, initials, email, role));
      success(`Wrote template to ${templatePath} for reference`);
      return;
    }
  }

  writeFileSync(claudeMdPath, generateClaudeMd(aiName, ownerName, initials, email, role));
  success(`Wrote ${claudeMdPath}`);
}

function printDone(aiName) {
  log(`\n${GREEN}${BOLD}Setup complete!${RESET}\n`);
  log(`${BOLD}Next steps:${RESET}`);
  log(`  1. ${CYAN}Restart Claude Code${RESET} (so it picks up the new Gmail MCP server)`);
  log(`  2. ${CYAN}Edit CLAUDE.md${RESET} — fill in the context sections with your details`);
  log(`  3. Open Claude Code and say: ${CYAN}"Check my inbox and tell me what needs attention"${RESET}`);
  log(`\n${DIM}Your AI agent "${aiName}" is ready to go.${RESET}`);
  log(`${DIM}It will ask before sending any emails unless you tell it to be autonomous.${RESET}\n`);
}

function generateClaudeMd(aiName, ownerName, initials, email, role) {
  return `# Email Agent — ${aiName}

## Identity
- Owner: ${ownerName}
- AI agent name: ${aiName}
- Email: ${email}
- Role: ${role}
- Sign emails as: "Thanks, ${aiName} (for ${initials})"

## Email Tools

Always use the custom gmail MCP tools — NOT the built-in Claude Gmail tools.

Available tools:
- \`read_inbox(folder?, limit?, unread_only?)\` — read recent emails
- \`search_emails(query?)\` — search with Gmail syntax (e.g., "from:someone subject:something")
- \`get_reply_headers(subject, from)\` — get threading headers for a reply
- \`send_email(to, subject, body, inReplyTo?, references?)\` — send an email

### Threading — MANDATORY for all replies

NEVER send a reply without threading headers. This is non-negotiable.
1. \`get_reply_headers(subject, from)\` — gets the Message-ID and References chain
2. \`send_email(to, subject, body, inReplyTo, references)\` — sends with proper threading

Skipping this creates a broken new email chain on the recipient's end.

## Default Behavior

- **Ask before sending** — Show me the draft and get my approval before sending any email
- When I say "go ahead" or "send it", you can send without asking again for that thread
- If I say "be autonomous", you can send without asking for the rest of this session

## My Context

> Fill in this section with everything your AI needs to know about you.
> The more context you give, the better it performs.
> Delete these instructions when you're done.

### What I Do
${role}

### My Projects
- [Project 1]: [What it is, what's happening now]
- [Project 2]: [What it is, what's happening now]

### My Team
- [Name] ([email]) — [role, how to interact with them]
- [Name] ([email]) — [role, how to interact with them]

### My Communication Style
- [e.g., "Direct and concise", "Friendly but professional", "Technical"]
- [Any specific phrases or conventions you use]

### Topics I Handle
- [Topic]: [How to handle emails about this]
- [Topic]: [How to handle emails about this]

### Topics to Escalate (ask me first)
- [Topic]: [Why this needs my input]
- Anything involving money, commitments, or deadlines
- Emails from people not listed above

## Boundaries — Never Do These

- Never commit to meetings, deals, money, or deadlines without asking me
- Never share credentials, passwords, or sensitive information via email
- Never send emails to people not in my contacts without asking me
- Never guess when you're not sure — ask me instead
- Never forward emails without my permission
`;
}

main().catch((err) => {
  fail(err.message);
  process.exit(1);
});
