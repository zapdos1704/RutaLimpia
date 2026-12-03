import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.116.0/+esm';
const SUPABASE_URL     = 'https://psbxfrwcubgwmycztiqu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBzYnhmcndjdWJnd215Y3p0aXF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc2OTkyNzEsImV4cCI6MjA5MzI3NTI3MX0.EYCGIACWSP9ByEeiAHSnIN_Z6k7IxDkf0shIiJVZF2g';

// En la vista previa local las solicitudes siempre van al Supabase local.
const localPanel = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const publicKey = localPanel ? (await (await fetch('/panel-local.json', { cache: 'no-store' })).json()).anonKey : SUPABASE_ANON_KEY;
export const sb = createClient(localPanel ? 'http://127.0.0.1:54321' : SUPABASE_URL, publicKey);
