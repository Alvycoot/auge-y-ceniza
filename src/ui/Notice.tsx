/** Mensaje a pantalla completa: carga y errores. */
export function Notice({ title, children }: { title: string; children: string }) {
  return (
    <main className="portada">
      <h1>{title}</h1>
      <p>{children}</p>
    </main>
  )
}
