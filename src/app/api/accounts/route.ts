// LEGACY accounts API — больше не используется после перехода на Workspace/SourceConnection.
// Оставлен пустым, чтобы не ломать импорты; можно удалить после очистки UI.
export async function GET() {
  return new Response("Deprecated", { status: 410 });
}

export async function POST() {
  return new Response("Deprecated", { status: 410 });
}
