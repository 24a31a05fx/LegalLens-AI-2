# LegalLens AI

**Intelligent Legal Document Analysis & Clause Intelligence**

[![CI](https://github.com/Bisman-Singh/clausesaathi/actions/workflows/ci.yml/badge.svg)](https://github.com/Bisman-Singh/clausesaathi/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/badge/coverage-100%25-brightgreen.svg)](TESTING.md)
[![Accessibility](https://img.shields.io/badge/accessibility-WCAG%202.2%20AA%20Target-blue.svg)](ACCESSIBILITY.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

LegalLens AI is an intelligent legal-tech platform engineered to make complex contracts, notices, and agreements immediately comprehensible and verifiable before signing.

The application deterministically parses documents into traceable clauses, provides plain-language explanations cited line-by-line, performs timeline deadline arithmetic, flags contractual risks against live legislation via the IndiaCode API, highlights intra-document contradictions, offers side-by-side version comparison, and grounds interactive Q&A directly in verified document text.

> **Disclaimer**: LegalLens AI is an informational technology tool and does not provide legal advice. Users should consult a qualified legal professional or their District Legal Services Authority for legal decisions.

---

## Target Audience

LegalLens AI is designed for:

- **Tenants & Homeowners**: Reviewing residential lease agreements, maintenance addenda, and eviction or rent escalation notices.
- **Employees & Contractors**: Analyzing employment contracts, non-disclosure agreements (NDAs), non-compete clauses, and IP assignment deeds.
- **Small Business Owners & Freelancers**: Evaluating vendor supply contracts, service level agreements (SLAs), and commercial terms.
- **Legal-Aid Seekers**: Individuals checking qualification thresholds for free legal assistance under Section 12 of the Legal Services Authorities Act, 1987.
- **Advocates & Legal Clinics**: Streamlining pre-consultation intake by assembling evidentiary checklists and structured clause briefs.

---

## The Problem Statement

Every day, individuals and small business owners sign agreements that determine their housing, livelihoods, finances, and intellectual property. Most sign without understanding the fine print.

Traditional approaches present significant barriers:

- **Consultation Barriers**: Engaging legal counsel to review everyday agreements (such as residential leases or employment offers) can be cost-prohibitive and time-consuming.
- **Unverifiable Generic AI**: Standard generative AI chatbots hallucinate statutory provisions, conflate jurisdictional acts, invent clause references, and lack grounding mechanisms to prove where their interpretations originate.
- **Inflexible Review Formats**: Users often struggle to track changes across redlines or understand how dates and notice periods compound in practice.

**LegalLens AI is built upon an uncompromising principle**: _**Nothing on screen is unverifiable.**_

---

## Key Features

| Capability                                       | What LegalLens AI Delivers                                                                                                                                             | Implementation                                                |
| :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| **Plain-Language Document Analysis**             | Transforms complex legalese into clear, plain-language summaries where every sentence cites the specific clause from which it is derived.                              | `lib/analysis/analyze.ts`, `lib/analysis/schemas.ts`          |
| **Deterministic Clause Segmentation**            | Splits input documents into discrete, indexed clauses (`c1..cN`) using deterministic regex patterns rather than generative guesses.                                    | `lib/document/segment.ts`                                     |
| **Verified Statutory Citations**                 | Automatically verifies clause citations. Any citation tag invented or misattributed by an AI model is stripped before rendering and tallied transparently.             | `lib/analysis/citations.ts`                                   |
| **Statutory Risk Detection**                     | Identifies potential risks, assigns severity levels (Low, Medium, High), and queries the official IndiaCode API for governing legislative provisions and direct links. | `lib/statute/indiacode.ts`, `lib/statute/domain.ts`           |
| **Interactive Deadline Computation**             | Extracts explicit and relative deadlines, allowing users to input anchor dates (e.g. commencement date, notice receipt) to compute precise calendar milestones.        | `lib/deadlines/compute.ts`, `components/analyze/timeline.tsx` |
| **Intra-Document Contradiction Audit**           | Identifies internal inconsistencies where distinct clauses conflict, defined terms shift meaning, or numbers diverge.                                                  | `lib/analysis/schemas.ts`                                     |
| **Clause-by-Clause Version Comparison**          | Compares two drafts via deterministic sequence alignment and word-level diffing, prompting AI only to explain modified clauses and indicate who benefits.              | `app/compare/`, `lib/compare/diff.ts`                         |
| **Grounded Streaming Q&A**                       | Answers document inquiries through a streaming chat panel strictly grounded in document text, backed by a read-only statute search tool.                               | `app/api/ask/`, `lib/qa/`                                     |
| **Legal Aid Eligibility Screening**              | Offers an instant self-check for free legal assistance under Section 12 of the Legal Services Authorities Act, 1987.                                                   | `lib/legal-aid/eligibility.ts`                                |
| **Pre-Lawyer Consultation Preparation**          | Generates a tailored checklist of evidentiary documents to gather and targeted questions to take to an advocate.                                                       | `components/analyze/checklist.tsx`                            |
| **Zero-Database Privacy Architecture**           | Processes documents entirely in-memory per request with zero server storage. Client state persists solely in browser session storage (`useSyncExternalStore`).         | `lib/client/analysis-store.ts`, `lib/client/storage.ts`       |
| **Bilingual Accessibility (WCAG 2.2 AA Target)** | Full English and Hindi support with dynamic `document.documentElement.lang` switching, screen-reader live regions, and automated axe-verified keyboard navigability.   | `lib/i18n/`, `components/locale-provider.tsx`                 |

---

## How LegalLens AI Works

```mermaid
flowchart TD
    User([User: Paste Text, Upload PDF, Photo, or Sample]) --> InputGuard[HTTP Guards: Same-Origin, Size Caps, Rate Limits]
    InputGuard --> ParseDoc[Document Ingestion: unpdf Extraction or Multimodal Transcription]
    ParseDoc --> Segment[Deterministic Clause Segmentation: c1 .. cN]
    Segment --> CacheCheck{Cache Hit?}
    CacheCheck -- Yes (SHA-256 Match) --> BriefReady[Load Cached Brief]
    CacheCheck -- No --> AIChain[Vercel AI SDK Fallback Chain: Gemini 3.6 -> 3.5 -> 3.1 -> OpenAI]
    AIChain --> WireValidate[Zod Validation: Wire to Strict Domain Schema]
    WireValidate --> CitationCheck[Citation Verification: Strip Non-Existent Clause IDs]
    CitationCheck --> StatuteQuery[Query IndiaCode API: Jurisdiction Filter & Match]
    StatuteQuery --> SaveCache[Save Result to LRU Cache]
    SaveCache --> BriefReady
    BriefReady --> ClientRender[Render Analysis Workspace: Timeline, Risks, Checklist, Q&A]
    ClientRender --> AskAPI[Interactive Streaming Q&A: Grounded Document Context + Statute Tool]
    ClientRender --> CompareMode[Document Diff Mode: Deterministic Word Diff + AI Explanation]
```

---

## Architecture & Design Decisions

### 1. Deterministic Where Possible, Generative Where Essential

Generative AI is reserved exclusively for natural language comprehension and synthesis. Clause segmentation, deadline arithmetic, text diffing, citation verification, jurisdiction matching, and legal-aid qualification are executed by deterministic TypeScript modules verified by automated unit tests.

### 2. Provider Fallback Resilience Chain

To ensure constant availability without single-point-of-failure constraints:

- **Primary Tier**: Google Gemini (`gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`), each drawing from separate free-tier quota pools.
- **Secondary Tier**: Optional OpenAI fallback (`gpt-5-mini` or custom model) triggered automatically if Gemini keys are unavailable or rate-limited.
- Per-call timeouts and overall request deadlines are strictly enforced (`lib/constants.ts`).

### 3. Live Statutes via API, Never Model Hallucination

AI models are never permitted to generate legal statutes or citations from memory. The model outputs a targeted search phrase (e.g. `"security deposit refund rent act"`), and LegalLens AI queries the official IndiaCode API, prioritizing the user's specific state jurisdiction while falling back to central acts.

### 4. Zero-Persistence Privacy Guarantee

User agreements never touch a database or persistent server disk. In-flight requests exist solely in execution memory. Results are cached in a temporary in-memory LRU cache keyed by SHA-256 hashes of input parameters (holding results, never raw documents). Client state remains in `sessionStorage` until the browser tab closes.

### 5. Content Security Policy with Per-Request Nonces

Every HTML response generates a cryptographically secure random nonce via `proxy.ts`, enforcing strict CSP rules (`strict-dynamic`, no `unsafe-inline` scripts).

### 6. HTTP Request Guards & Trusted Reverse Proxy Model

All API endpoints pass through strict HTTP guards (`lib/http/guard.ts`) enforcing `Sec-Fetch-Site` same-origin boundaries and pre-parsing body size limits. Client rate limiting prioritizes `X-Real-IP` as authoritatively set by an upstream platform reverse proxy (e.g. Vercel), ignoring client-supplied `X-Forwarded-For` spoofing attempts.

---

## Technology Stack

- **Core Framework**: [Next.js 16.3.5](https://nextjs.org/) (App Router, dynamic per-request rendering, Turbopack)
- **UI & State**: [React 19.2.8](https://react.dev/), `useSyncExternalStore` for hydration-safe client storage
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/) with CSS variables and custom legal-tech design tokens
- **AI Orchestration**: [Vercel AI SDK](https://sdk.vercel.ai/) (`ai`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/react`)
- **Document Processing**: [`unpdf`](https://github.com/unjs/unpdf) for robust in-process PDF text extraction
- **Data Validation**: [Zod 4](https://zod.dev/) for strict runtime schema validation
- **Testing & Quality**: [Vitest 5](https://vitest.dev/), `@testing-library/react`, `vitest-axe` for automated WCAG accessibility audits
- **Code Standards**: ESLint 9 (complexity <= 10, max lines <= 80), TypeScript strict mode (`noUncheckedIndexedAccess`), Prettier

---

## Project Structure

```text
├── .github/
│   └── workflows/
│       ├── ci.yml                 # Automated verification pipeline (typecheck, lint, format, coverage, build)
│       └── codeql.yml             # CodeQL security analysis
├── app/
│   ├── about/page.tsx             # How LegalLens AI works, privacy, limitations
│   ├── accessibility/page.tsx     # WCAG 2.2 AA accessibility statement
│   ├── api/
│   │   ├── analyze/route.ts       # POST /api/analyze endpoint
│   │   ├── ask/route.ts           # POST /api/ask streaming Q&A endpoint
│   │   └── compare/route.ts       # POST /api/compare diff endpoint
│   ├── compare/page.tsx           # Document version comparison page
│   ├── error.tsx                  # Global error boundary with recovery action
│   ├── globals.css                # Legal-tech design tokens & WCAG AA contrast rules
│   ├── icon.svg                   # LegalLens AI precision lens mark
│   ├── layout.tsx                 # Root layout with metadata and site chrome
│   ├── not-found.tsx              # 404 handler
│   └── page.tsx                   # Main document analysis workspace
├── components/
│   ├── analyze/                   # Document analysis UI components
│   │   ├── analysis-view.tsx      # Comprehensive brief renderer
│   │   ├── ask-panel.tsx          # Grounded streaming Q&A chat
│   │   ├── at-a-glance.tsx        # Executive summary counters
│   │   ├── brief-header.tsx       # Document metadata, jurisdiction, print action
│   │   ├── checklist.tsx          # Action items and evidentiary checklist
│   │   ├── clause-link.tsx        # Accessible pill buttons jumping to clause anchors
│   │   ├── clause-list.tsx        # Full clause viewer with highlight targets
│   │   ├── document-form.tsx      # Upload dropzone, text paste, sample selector
│   │   ├── hero.tsx               # Homepage header and key value props
│   │   ├── legal-aid-panel.tsx    # Section 12 legal-aid eligibility checker
│   │   ├── risk-list.tsx          # Categorized risk cards with IndiaCode links
│   │   ├── timeline.tsx           # Interactive deadline computation & timeline
│   │   └── workspace.tsx          # Homepage controller and state orchestration
│   ├── compare/                   # Document comparison UI components
│   │   ├── diff-view.tsx          # Clause-by-clause visual word diff
│   │   └── workspace.tsx          # Compare input form and result state
│   ├── ui/                        # Reusable accessible primitives (Button, Card, Alert, Dropzone, Field)
│   ├── locale-provider.tsx        # Bilingual store with localStorage persistence
│   ├── site-header.tsx            # Header navigation with LegalLens AI brand mark
│   ├── site-footer.tsx            # Legal disclaimer and attribution links
│   └── skip-link.tsx              # Keyboard accessibility skip link
├── lib/
│   ├── ai/                        # Model chain, persona prompt, provider client
│   ├── analysis/                  # Segmentation pipeline, Zod schemas, prompts, citation verification
│   ├── cache/                     # In-memory LRU cache
│   ├── client/                    # Browser api clients, sessionStorage stores, image compression
│   ├── compare/                   # Deterministic diffing, similarity metrics, change explanations
│   ├── content/                   # English and Hindi long-form page copy
│   ├── deadlines/                 # UTC calendar arithmetic and date calculations
│   ├── document/                  # PDF extraction, image transcription, clause segmentation
│   ├── http/                      # Rate limiter, size limits, same-origin guards
│   ├── i18n/                      # Bilingual translation dictionary (en/hi)
│   ├── legal-aid/                 # NALSA legal aid criteria & state threshold checks
│   ├── qa/                        # Injection guards, question relevance gates, streaming tools
│   ├── samples/                   # Synthetic legal document samples for demo
│   └── statute/                   # IndiaCode search client, geo-matching, jurisdiction resolver
├── tests/                         # 51 test suites covering 100% lines, statements, branches, functions
├── ARCHITECTURE.md                # In-depth architectural blueprint
├── ACCESSIBILITY.md               # WCAG 2.2 AA accessibility audit details
├── CONTRIBUTING.md                # Contribution guidelines and code standards
├── SECURITY.md                    # Threat model and security controls
├── TESTING.md                     # Test strategy and execution guide
└── package.json                   # Project metadata and dependency definitions
```

---

## Getting Started

### Prerequisites

- Node.js version `>= 20.9.0`
- npm version `>= 10.0.0`
- A Google Generative AI API key (free tier available at [Google AI Studio](https://aistudio.google.com/apikey))

### Installation

1. Clone the repository and navigate to the project directory:

   ```bash
   git clone https://github.com/Bisman-Singh/clausesaathi.git legallens-ai
   cd legallens-ai
   ```

2. Install dependencies:

   ```bash
   npm ci
   ```

3. Configure your environment variables:

   ```bash
   cp .env.example .env.local
   ```

   Open `.env.local` and configure your API key:

   ```env
   GOOGLE_GENERATIVE_AI_API_KEY=your_gemini_api_key_here
   ```

4. Start the local development server:
   ```bash
   npm run dev
   ```
   Visit [http://localhost:3000](http://localhost:3000) in your browser.

---

## Environment Variables

| Variable                       | Required              | Type   | Description                                                                    |
| :----------------------------- | :-------------------- | :----- | :----------------------------------------------------------------------------- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | **Yes** (for live AI) | Secret | Google Gemini API key used across the primary model fallback chain.            |
| `OPENAI_API_KEY`               | Optional              | Secret | OpenAI API key used as an automatic fallback when Gemini quotas are exhausted. |
| `OPENAI_MODEL`                 | Optional              | Config | Custom OpenAI model identifier (defaults to `gpt-5-mini`).                     |

> [!IMPORTANT]
> API keys are private credentials and must never be committed to source control. Store secrets exclusively in `.env.local` or host provider environment configuration. A public template is provided in `.env.example`.

---

## Development & Verification Commands

LegalLens AI provides an exhaustive suite of development, testing, and static analysis scripts:

```bash
# Start local development server with Turbopack
npm run dev

# Create an optimized production build
npm run build

# Start local production server
npm start

# Run ESLint across all codebase files
npm run lint

# Automatically fix linting issues where supported
npm run lint:fix

# Verify code formatting with Prettier
npm run format:check

# Format codebase with Prettier
npm run format

# Perform strict TypeScript type inspection without emitting files
npm run typecheck

# Execute unit, integration, and accessibility tests
npm test

# Run tests with strict 100% threshold enforcement across lines, branches, functions, and statements
npm run test:coverage

# Run Vitest in interactive watch mode
npm run test:watch

# Execute complete verification pipeline (typecheck + lint + format:check + test:coverage + build)
npm run verify
```

---

## User Workflow & Usage

### 1. Document Ingestion

- **Direct Paste**: Paste text into the document input area (minimum 80 characters, maximum 60,000 characters).
- **PDF Upload**: Upload a PDF (up to 4 MB and 40 pages). Text layers are parsed locally via `unpdf`.
- **Image / Scan Upload**: Upload PNG, JPG, or WebP images of agreements. Images are downscaled in-browser and transcribed via multimodal AI.
- **Sample Selection**: Test the application instantly with pre-loaded synthetic samples (Residential Lease, Employment Offer, Fitness Club Terms, Landlord Notice).

### 2. Context & Jurisdiction (Optional)

- Provide personal context (e.g., _"I am a tenant looking to break my lease early"_).
- Select a state jurisdiction or click **Use my location** (which matches coordinates locally against anchor coordinates without sending your location to any remote server).

### 3. Review Analysis

- **Summary**: Concise bullet points explaining key obligations and implications, linked to clause citations.
- **Key Terms**: Plain-language definitions for legal terminology.
- **Obligations & Deadlines**: Chronological milestones with inputs to compute actual dates from anchor events.
- **Risks & Statutory Flags**: Categorized contractual risks accompanied by direct IndiaCode statute references.
- **Checklist & Questions**: Actionable list of items to gather and questions to ask an attorney.
- **Legal Aid Panel**: Self-check to determine eligibility for free legal aid.

### 4. Interactive Q&A

- Ask specific questions in the **Ask** panel. Responses stream in real-time, grounded in document clauses with read-only statute search tool calls.

### 5. Document Version Comparison

- Navigate to `/compare` to input two versions of an agreement.
- View a color-coded word-level diff alongside AI explanations of modified terms, severity assessments, and who benefits from each revision.

---

## API Documentation

### 1. Document Analysis

`POST /api/analyze`

**Request Body (JSON or Multipart Form Data)**:

- `text` (string, optional if file provided): Document text.
- `file` (File, optional): PDF or image file.
- `situation` (string, optional): Context description.
- `state` (string, optional): State jurisdiction.
- `locale` (`"en"` | `"hi"`): Target language.

**Response**:

```json
{
  "document": {
    "title": "Residential Lease Agreement",
    "charCount": 1420,
    "clauses": [{ "id": "c1", "heading": "1. Term", "text": "The tenancy is for eleven months..." }]
  },
  "result": {
    "brief": {
      "documentType": "Rent agreement",
      "parties": ["Landlord", "Tenant"],
      "summary": [{ "text": "...", "clauseIds": ["c1"] }],
      "keyTerms": [],
      "obligations": [],
      "risks": [],
      "inconsistencies": [],
      "nextSteps": [],
      "questionsForLawyer": [],
      "checklist": []
    },
    "model": "gemini-3.6-flash",
    "droppedCitations": 0
  },
  "jurisdiction": { "state": "Karnataka", "basis": "document" },
  "source": "text"
}
```

### 2. Grounded Q&A

`POST /api/ask`

**Request Body (JSON)**:

- `documentText` (string): Full document text context.
- `state` (string): Current state jurisdiction.
- `messages` (Array): Conversation history (up to 12 turns).

**Response**:
UI Message Stream with incremental text chunks and optional statute tool lookup results.

### 3. Document Comparison

`POST /api/compare`

**Request Body (JSON)**:

- `before` (string): Original document version.
- `after` (string): Revised document version.
- `locale` (`"en"` | `"hi"`): Target language.

**Response**:

```json
{
  "summary": { "unchanged": 5, "modified": 2, "added": 1, "removed": 0 },
  "changes": [
    { "kind": "modified", "before": { ... }, "after": { ... }, "segments": [...] }
  ],
  "explanations": [
    { "index": 1, "explanation": "...", "severity": "medium", "whoBenefits": "Tenant" }
  ]
}
```

---

## Testing Strategy & Coverage Policy

LegalLens AI enforces a rigorous automated testing discipline:

- **Strict 100% Coverage Thresholds**: The project configuration (`vitest.config.mts`) enforces a mandatory 100% threshold on statements, branches, functions, and lines across all 51 test suites.
- **Deterministic Test Harnesses**: Calendar deadlines, diffing alignments, regex segmentation, and statute resolvers run deterministically with fixed date injections.
- **Mock Model Isolation**: Provider calls are stubbed through the Vercel AI SDK mock model runner, preventing live network flakiness in CI while proving wire schema compliance.
- **Automated Accessibility Testing**: Every component, form, result view, and page is audited in-test using `vitest-axe` alongside user-event keyboard simulations.
- For full testing documentation, refer to [TESTING.md](TESTING.md).

---

## Security Architecture

The application is architected around defense-in-depth principles:

- **Per-Request CSP Nonces**: `proxy.ts` mints cryptographic nonces for dynamic Next.js rendering with `strict-dynamic` and no `'unsafe-inline'` script execution.
- **HTTP Guards**: `lib/http/guard.ts` verifies `Sec-Fetch-Site` origin legitimacy, caps declared and raw content lengths, and validates all JSON payloads against strict Zod schemas.
- **Client IP Trust Boundary**: `clientAddress()` prioritizes `X-Real-IP` as authoritatively populated by upstream platform reverse proxies (e.g. Vercel), ignoring client-supplied `X-Forwarded-For` spoofing attempts.
- **Rate Limiting Protection**: `lib/http/rate-limit.ts` enforces sliding-window rate limits bounded by a deterministic FIFO cache with zero unbounded memory growth under unique key flooding.
- **Prompt Injection Defense**: Q&A queries pass regex screens and an independent classification gate before reaching document context.
- **Zero Persistence**: Document content is held in memory for request duration only, with zero server database storage.
- For full threat modeling details, refer to [SECURITY.md](SECURITY.md).

---

## Accessibility Practices & Scope

LegalLens AI was developed with web accessibility as a foundational requirement:

- **Design Target**: Engineered to meet the requirements of WCAG 2.2 Level AA.
- **Keyboard Navigability**: Every interactive element (clause tags, timeline anchors, tabs, modal forms) is reachable and operable via keyboard alone with visible focus indicators.
- **Skip Navigation**: A skip-to-main-content link is the initial tab stop on every view.
- **Screen Reader Architecture**: Dynamic status changes, Q&A streaming completions, and form errors are announced through polite ARIA live regions and semantic landmarks.
- **Color Independence & Contrast**: Color is never the sole communicator of information (text markers, icons, and text labels accompany all diffs and risk tags), and color pairs maintain ≥ 4.5:1 contrast ratios.
- **Audit Status**: Verified via automated `vitest-axe` testing and manual keyboard walkthroughs. Formal certification across diverse assistive hardware (JAWS, NVDA, VoiceOver) requires ongoing manual audits.
- For the complete checklist and testing procedures, refer to [ACCESSIBILITY.md](ACCESSIBILITY.md).

---

## Limitations

- **Scans & Photographs**: Image recognition and document transcription rely on multimodal generative AI rather than specialized optical character recognition (OCR) engines. Transcriptions are explicitly marked with an alert advising users to verify names, dates, and amounts against originals.
- **Legislation vs. Case Law**: IndiaCode provides legislative acts and statutes; it does not catalog judicial precedents or case law judgments.
- **Rate Limiting Scope**: Rate limiters operate in-memory on each server instance.
- **Hindi Localization**: Hindi explanations are generated using model synthesis with registered terminology guidance; interface strings are human-reviewed.

---

## Future Roadmap

- [ ] Export analysis briefs to standardized Word (.docx) and Markdown reports.
- [ ] Support for regional languages beyond Hindi (e.g. Tamil, Telugu, Bengali, Marathi).
- [ ] Integration with state-specific e-court portal cause lists.
- [ ] Multi-document folder workspaces for complex corporate transaction binders.

---

## Legal Disclaimer

LegalLens AI is an informational technology tool designed to enhance legal document literacy. It does not provide legal advice, representation, or opinions, and cannot substitute for the advice of an advocate licensed to practice in your jurisdiction. Never disregard professional legal advice or delay seeking it because of information provided by LegalLens AI.

---

## Credits & Attribution

LegalLens AI is built upon and substantially personalized from the foundational open-source architecture of [**ClauseSaathi**](https://github.com/Bisman-Singh/clausesaathi), originally created by **Bisman Singh**.

We gratefully acknowledge the core design decisions, robust deterministic segmentation foundations, WCAG 2.2 AA accessibility architecture, and IndiaCode API integration established in the original project, released under the MIT License.

---

## License

This project is open source and available under the terms of the [MIT License](LICENSE).
