-- Enable pgvector extension for semantic searches and agent vector embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- Departments Configuration Table
CREATE TABLE IF NOT EXISTS departments (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    budget NUMERIC(15, 2) DEFAULT 0.00,
    manager_id VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Autonomous Workforce / Agent Profiles
CREATE TABLE IF NOT EXISTS agents (
    agent_id VARCHAR(100) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    role VARCHAR(100) NOT NULL,
    department_id INT REFERENCES departments(id) ON DELETE SET NULL,
    skills TEXT[],
    performance_score NUMERIC(3, 2) DEFAULT 1.00,
    system_prompt TEXT NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Long-term Semantic Memory (pgvector)
CREATE TABLE IF NOT EXISTS agent_memory (
    id SERIAL PRIMARY KEY,
    agent_id VARCHAR(100) REFERENCES agents(agent_id) ON DELETE CASCADE,
    context_key VARCHAR(255),
    memory_text TEXT NOT NULL,
    embedding vector(1536), -- Designed for OpenAI or standard Cohere/Gemini embeddings
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Boardroom Meeting Minutes and Debate Logs
CREATE TABLE IF NOT EXISTS boardroom_sessions (
    session_id VARCHAR(100) PRIMARY KEY,
    topic TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'scheduled', -- scheduled, debating, concluded
    resolution TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS debate_rounds (
    id SERIAL PRIMARY KEY,
    session_id VARCHAR(100) REFERENCES boardroom_sessions(session_id) ON DELETE CASCADE,
    agent_id VARCHAR(100) REFERENCES agents(agent_id) ON DELETE SET NULL,
    argument TEXT NOT NULL,
    embedding vector(1536),
    round_sequence INT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
