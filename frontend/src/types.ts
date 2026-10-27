export interface User {
  user_id: number;
  admin_id?: number;
  account_type?: "admin";
  username: string;
  avatar_url: string | null;
  bio?: string | null;
  registered_at?: string;
  role_ref?: { name: "user" | "moderator" | "admin" | string } | null;
  account_status?: "active" | "banned" | "deleted";
}
export interface Tag {
  tag_id: number;
  name: string;
  color: string | null;
}
export interface Category {
  category_id: number;
  name: string;
  description: string | null;
  sort_order: number;
  _count: { topic_category_id_links: number };
}
export interface ForumSettings {
  registration_enabled: boolean;
  allowed_file_types: string[];
  max_file_size_mb: number;
  max_attachments_per_message: number;
}
export interface Topic {
  topic_id: number;
  title: string;
  author_id: number;
  created_at: string;
  last_activity_at: string;
  status: string;
  is_pinned?: boolean;
  edition: string | null;
  game_version: string | null;
  category_ref: Category;
  author_ref: User;
  topic_tag_topic_id_links: { tag_ref: Tag }[];
  _count: { message_topic_id_links: number };
}
export interface Attachment {
  attachment_id: number;
  file_name: string;
  file_url: string;
  file_type: string | null;
}
export interface Message {
  message_id: number;
  topic_id: number;
  parent_message_id: number | null;
  author_id: number;
  body: string;
  created_at: string;
  updated_at: string | null;
  status: string;
  author_ref: User | null;
  attachment_message_id_links: Attachment[];
  reaction_message_id_links: { user_id: number; emoji: string }[];
}
export interface Upload {
  upload_id: string;
  file_name: string;
  file_type: string;
  url: string;
}
export interface List<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface Thread {
  topic: Topic;
  messages: Message[];
  total: number;
  page: number;
  pageSize: number;
  bookmarked: boolean;
  subscribed: boolean;
}
export interface Notice {
  notification_id: number;
  topic_id: number | null;
  message_id: number | null;
  type: string;
  read_at: string | null;
  created_at: string;
  topic_ref: { title: string; status: string } | null;
}
