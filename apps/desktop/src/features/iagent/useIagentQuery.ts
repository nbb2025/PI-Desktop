import { useEffect, useState } from "react";

type QueryResult<T> =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: T };

export function useIagentQuery<T>(load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    load: () => Promise<T>;
    attempt: number;
    result: QueryResult<T>;
  }>();

  useEffect(() => {
    let active = true;
    void load().then(
      (data) => { if (active) setSettled({ load, attempt, result: { status: "ready", data } }); },
      () => { if (active) setSettled({ load, attempt, result: { status: "error" } }); },
    );
    return () => { active = false; };
  }, [load, attempt]);

  const result: QueryResult<T> = settled?.load === load && settled.attempt === attempt
    ? settled.result : { status: "loading" };
  return { result, reload: () => setAttempt((current) => current + 1) };
}
