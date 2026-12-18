import type { DataStatus, Metric } from './types'

export interface Experience {
  id: string
  role: string
  organisation: string
  dates: string
  start: string
  end: string
  location?: string
  summary: string
  /** Bullet facts — used as narrative copy, never rendered as a raw list. */
  facts: string[]
  metrics: Metric[]
  technologies: string[]
  dataStatus: DataStatus
  chapter: string
}

export const experience: Experience[] = [
  {
    id: 'metaview',
    role: 'AI & Data Analysis Engineer',
    organisation: 'Metaview',
    dates: 'Jun 2026 – Sep 2026',
    start: '2026-06',
    end: '2026-09',
    chapter: 'metaview',
    dataStatus: 'verified',
    summary:
      'Built and evaluated retrieval, vision and analytics systems over large document, image and record corpora.',
    facts: [
      'Processed and structured a corpus of over 500,000 documents for retrieval and generation.',
      'Prototyped a RAG chatbot answering internal queries against the corpus.',
      'Trained and evaluated an image classifier over a 50,000+ image dataset.',
      'Built automated Python and SQL pipelines for ingestion, transformation and reporting.',
      'Evaluated generation quality with BLEU, ROUGE and perplexity.',
    ],
    metrics: [
      { label: 'Documents processed', value: '500K+', numeric: 500000, suffix: '+' },
      { label: 'Text-generation relevance', value: '+35%', numeric: 35, prefix: '+', suffix: '%' },
      { label: 'RAG query accuracy', value: '90%+', numeric: 90, suffix: '%+' },
      { label: 'Support response time', value: '−60%', numeric: 60, prefix: '−', suffix: '%' },
      { label: 'Images classified', value: '50K+', numeric: 50000, suffix: '+' },
      { label: 'Image classification accuracy', value: '92%', numeric: 92, suffix: '%' },
      { label: 'Manual labelling time', value: '−70%', numeric: 70, prefix: '−', suffix: '%' },
      { label: 'Records analysed', value: '1M+', numeric: 1000000, suffix: '+' },
      { label: 'Reporting time', value: '−40%', numeric: 40, prefix: '−', suffix: '%' },
      { label: 'Churn forecast accuracy', value: '+25%', numeric: 25, prefix: '+', suffix: '%' },
      { label: 'Coherence score', value: '+25%', numeric: 25, prefix: '+', suffix: '%' },
    ],
    technologies: ['Python', 'SQL', 'NLP / RAG', 'Deep Learning', 'TensorFlow', 'Pandas', 'NumPy', 'Model Evaluation', 'Feature Engineering', 'EDA'],
  },
  {
    id: 'kcl-gta',
    role: 'Graduate Teaching Assistant',
    organisation: "King's College London",
    dates: 'Sep 2025 – Jun 2026',
    start: '2025-09',
    end: '2026-06',
    chapter: 'teaching',
    dataStatus: 'verified',
    summary:
      'Ran labs and tutorials, debugged student code live, and taught testing, complexity and clean code.',
    facts: [
      'Led weekly labs and tutorials for undergraduate computer science modules.',
      'Debugged student code live and taught systematic fault isolation.',
      'Taught testing discipline, algorithmic complexity and clean code practice.',
    ],
    metrics: [],
    technologies: ['Java', 'Python', 'Testing', 'Algorithms', 'Debugging'],
  },
  {
    id: 'pansofia',
    role: 'Full-Stack Web Developer',
    organisation: 'Pansofia / Grupo Newport',
    dates: 'Jun 2025 – Sep 2025',
    start: '2025-06',
    end: '2025-09',
    chapter: 'pansofia',
    dataStatus: 'verified',
    summary:
      'Led a team of six engineers and designers delivering fourteen production websites, two weeks ahead of schedule.',
    facts: [
      'Led a team of 6 software engineers and designers.',
      'Delivered 14 professional websites into production.',
      'Completed launches two weeks ahead of schedule.',
      'Personally built the majority of the front-end and back-end across the portfolio.',
      'Deployed and maintained the sites on private server infrastructure.',
      'Delivered measurable increases in client engagement.',
    ],
    metrics: [
      { label: 'Websites shipped', value: '14', numeric: 14 },
      { label: 'Engineers & designers led', value: '6', numeric: 6 },
      { label: 'Ahead of schedule', value: '2 weeks', numeric: 2, suffix: ' weeks' },
      { label: 'Front & back-end built', value: '80%+', numeric: 80, suffix: '%+' },
    ],
    technologies: ['JavaScript', 'TypeScript', 'Vue.js', 'React', 'Laravel', 'PHP', 'MySQL', 'HTML', 'CSS', 'Git', 'Linux'],
  },
  {
    id: 'focus',
    role: 'Co-Founder & Developer',
    organisation: 'Wyllex',
    dates: 'May 2024 – Jun 2026',
    start: '2024-05',
    end: '2026-06',
    chapter: 'focus',
    dataStatus: 'verified',
    summary:
      'AI-powered educational application that generates personalised short-form learning videos end to end.',
    facts: [
      'Co-founded and built an AI application generating personalised short-form learning videos.',
      'Designed the pipeline from prompt to script to narrated, captioned, rendered video.',
      'Integrated content generation, voice synthesis, captioning and multiple visual formats.',
      'Built the mobile experience on top of automated rendering pipelines.',
    ],
    metrics: [],
    technologies: ['Python', 'TypeScript', 'React', 'NLP', 'Deep Learning', 'Video Rendering', 'Text-to-Speech', 'Mobile'],
  },
]

export const experienceById = Object.fromEntries(experience.map((e) => [e.id, e]))
