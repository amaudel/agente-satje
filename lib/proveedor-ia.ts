import OpenAI from "openai";

export type ProveedorIA = "openai" | "deepseek";
type Env = Record<string, string | undefined>;
const ajustes = {
  openai: { etiqueta: "OpenAI", url: "https://api.openai.com/v1", modelo: "gpt-4o-mini" },
  deepseek: { etiqueta: "DeepSeek", url: "https://api.deepseek.com/v1", modelo: "deepseek-flash" },
} as const;

export function estadoProveedores(env: Env = process.env) {
  return {
    openai: Boolean(env.OPENAI_API_KEY?.trim()),
    deepseek: env.SATJE_ENABLE_DEEPSEEK === "1" && Boolean(env.DEEPSEEK_API_KEY?.trim()),
  };
}
export type EstadoProveedores = ReturnType<typeof estadoProveedores>;

export function seleccionarProveedor(valor: unknown, metodo: string | undefined, env: Env = process.env) {
  const id = valor === undefined ? "openai" : valor;
  if (id !== "openai" && id !== "deepseek") {
    return { ok: false, status: 400, error: "Proveedor de IA inválido. Elige OpenAI o DeepSeek." } as const;
  }
  if (id === "deepseek" && metodo !== "POST") {
    return { ok: false, status: 405, error: "Selecciona DeepSeek desde una acción explícita de la aplicación (POST)." } as const;
  }
  if (!estadoProveedores(env)[id]) {
    return { ok: false, status: 503, error: ajustes[id].etiqueta + " no está habilitado en el servidor." } as const;
  }
  const key = (id === "openai" ? env.OPENAI_API_KEY : env.DEEPSEEK_API_KEY)!.trim();
  return { ok: true, id, key, ...ajustes[id] } as const;
}

type Seleccion = Extract<ReturnType<typeof seleccionarProveedor>, { ok: true }>;
type Payload = Omit<OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, "model">;
export function crearIA(p: Seleccion) {
  const cliente = new OpenAI({
    apiKey: p.key, baseURL: p.url, maxRetries: 0, timeout: 18000,
    ...(p.id === "deepseek" ? { organization: null, project: null } : {}),
    fetch: (input, init) => fetch(input, { ...init, redirect: "error" }),
  });
  return {
    async completar(payload: Payload) {
      const extension = p.id === "deepseek" ? { thinking: { type: "disabled" } } : {};
      try {
        return await cliente.chat.completions.create({ ...payload, ...extension, model: p.modelo });
      } catch (e) {
        // Nunca entregar al log cuerpos de error del proveedor, cabeceras o
        // detalles que podrían contener texto del expediente.
        const status = e instanceof OpenAI.APIError ? e.status : undefined;
        const error = new Error("Fallo del proveedor de IA.");
        if (e instanceof OpenAI.APIConnectionTimeoutError) error.name = "TimeoutError";
        throw Object.assign(error, { status });
      }
    },
  };
}
