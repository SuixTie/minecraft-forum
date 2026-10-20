CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE SCHEMA IF NOT EXISTS forum_schema;

CREATE TABLE forum_schema.role (
    role_id SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    assigned_at TIMESTAMPTZ,
    description TEXT
);

CREATE TABLE forum_schema.users (
    user_id SERIAL PRIMARY KEY,
    role_id INTEGER REFERENCES forum_schema.role(role_id) ON DELETE SET NULL,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    account_status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (account_status IN ('active', 'banned', 'deleted')),
    avatar_url TEXT,
    bio TEXT
);

CREATE TABLE forum_schema.admin (
    admin_id SERIAL PRIMARY KEY,
    role_id INTEGER REFERENCES forum_schema.role(role_id) ON DELETE SET NULL,
    login VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL
);

CREATE TABLE forum_schema.user_session (
    session_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE,
    token UUID NOT NULL DEFAULT gen_random_uuid(),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    last_activity TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE forum_schema.category (
    category_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT
);

CREATE TABLE forum_schema.tag (
    tag_id SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    color VARCHAR(7)
);

CREATE TABLE forum_schema.topic (
    topic_id SERIAL PRIMARY KEY,
    category_id INTEGER NOT NULL REFERENCES forum_schema.category(category_id) ON DELETE RESTRICT,
    tag_id INTEGER REFERENCES forum_schema.tag(tag_id) ON DELETE SET NULL,
    author_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE RESTRICT,
    title VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    game_version VARCHAR(20),
    edition VARCHAR(10) CHECK (edition IN ('Java', 'Bedrock')),
    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'closed', 'pinned', 'hidden', 'deleted'))
);

CREATE TABLE forum_schema.message (
    message_id SERIAL PRIMARY KEY,
    topic_id INTEGER NOT NULL REFERENCES forum_schema.topic(topic_id) ON DELETE CASCADE,
    parent_message_id INTEGER REFERENCES forum_schema.message(message_id) ON DELETE SET NULL,
    author_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE RESTRICT,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'visible'
        CHECK (status IN ('visible', 'hidden', 'deleted'))
);

CREATE TABLE forum_schema.attachment (
    attachment_id SERIAL PRIMARY KEY,
    message_id INTEGER NOT NULL REFERENCES forum_schema.message(message_id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    file_url TEXT NOT NULL,
    file_type VARCHAR(50)
);

CREATE TABLE forum_schema.reaction (
    reaction_id SERIAL PRIMARY KEY,
    message_id INTEGER NOT NULL REFERENCES forum_schema.message(message_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE,
    emoji VARCHAR(10) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (message_id, user_id, emoji)
);

CREATE TABLE forum_schema.bookmark (
    user_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE,
    topic_id INTEGER NOT NULL REFERENCES forum_schema.topic(topic_id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, topic_id)
);

CREATE TABLE forum_schema.subscription (
    user_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE,
    topic_id INTEGER NOT NULL REFERENCES forum_schema.topic(topic_id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, topic_id)
);
CREATE TABLE forum_schema.notification (
    notification_id SERIAL PRIMARY KEY,
    recipient_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE,
    topic_id INTEGER REFERENCES forum_schema.topic(topic_id) ON DELETE SET NULL,
    message_id INTEGER REFERENCES forum_schema.message(message_id) ON DELETE SET NULL,
    type VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
);

CREATE TABLE forum_schema.complaint (
    complaint_id SERIAL PRIMARY KEY,
    reporter_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE RESTRICT,
    target_topic_id INTEGER REFERENCES forum_schema.topic(topic_id) ON DELETE SET NULL,
    target_message_id INTEGER REFERENCES forum_schema.message(message_id) ON DELETE SET NULL,
    target_user_id INTEGER REFERENCES forum_schema.users(user_id) ON DELETE SET NULL,
    reason VARCHAR(100) NOT NULL,
    explanation TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'reviewed', 'resolved', 'rejected')),
    reviewed_by INTEGER REFERENCES forum_schema.admin(admin_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE forum_schema.ban (
    ban_id SERIAL PRIMARY KEY,
    banned_user_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE,
    admin_id INTEGER NOT NULL REFERENCES forum_schema.admin(admin_id) ON DELETE RESTRICT,
    reason TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ,
    unban_date TIMESTAMPTZ
);

CREATE TABLE forum_schema.banned_words (
    word_id SERIAL PRIMARY KEY,
    word VARCHAR(100) NOT NULL UNIQUE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE forum_schema.moderation_event (
    event_id SERIAL PRIMARY KEY,
    executor_type VARCHAR(20) NOT NULL
        CHECK (executor_type IN ('user', 'system')),
    executor_user_id INTEGER REFERENCES forum_schema.users(user_id) ON DELETE SET NULL,
    topic_id INTEGER REFERENCES forum_schema.topic(topic_id) ON DELETE SET NULL,
    message_id INTEGER REFERENCES forum_schema.message(message_id) ON DELETE SET NULL,
    target_user_id INTEGER REFERENCES forum_schema.users(user_id) ON DELETE SET NULL,
    word_id INTEGER REFERENCES forum_schema.banned_words(word_id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);