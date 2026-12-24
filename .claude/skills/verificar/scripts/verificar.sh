#!/usr/bin/env bash
# Uso: bash .claude/skills/verificar/scripts/verificar.sh
# Corre formato (prettier --check, como el CI), lint, typecheck y test. Imprime 3 lineas o menos; la salida completa va a /tmp.
# Cada paso tiene un limite (5 min; las pruebas, 20 min): si se vence, se corta y el resumen dice cual fue.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."

registro="$(mktemp /tmp/barberly-api-verificar-XXXXXX.log)"
paso="$(mktemp /tmp/barberly-api-paso-XXXXXX.log)"
trap 'rm "$paso"' EXIT
en_curso=""
# `timeout` corre cada paso en su propio grupo de procesos: Ctrl-C no le llega solo y hay que avisarle.
interrumpir() {
  trap - INT TERM HUP
  if [[ -n "$en_curso" ]]; then
    kill -TERM "$en_curso" 2>/dev/null || true
    # No se sale hasta que el paso haya muerto: nunca quedan dos a la vez.
    wait "$en_curso" 2>/dev/null || true
  fi
  # Morir por la misma señal detiene también al guion que llamó a este.
  kill -"$1" $$
  exit 130
}
trap 'interrumpir INT' INT
trap 'interrumpir TERM' TERM
trap 'interrumpir HUP' HUP
fallo=0
primer_error=""
linea="api:"
separador=" "
conteo=""

# Mismo orden que el CI: el formato va primero.
for script in formato lint typecheck test; do
  if [[ "$script" == "formato" ]]; then
    orden=(npx prettier --check .)
  else
    orden=(npm run "$script")
  fi
  minutos=5
  [[ "$script" != "test" ]] || minutos=20

  inicio=$SECONDS
  codigo=0
  timeout --kill-after=30s "${minutos}m" "${orden[@]}" >"$paso" 2>&1 &
  en_curso=$!
  # Sin el aviso de bash cuando el paso muere por una señal.
  wait "$en_curso" 2>/dev/null || codigo=$?
  en_curso=""

  if [[ "$codigo" -eq 0 ]]; then
    resultado="ok"
  else
    resultado="falla"
    error=""
    # 124: cortado al vencer; 137: no obedecio y hubo que matarlo. Un 137 antes de tiempo es otra cosa.
    if [[ "$codigo" -eq 124 || "$codigo" -eq 137 ]] && ((SECONDS - inicio >= minutos * 60)); then
      resultado="vencido"
      error="se venció el límite de $minutos min"
    fi
    fallo=1
    if [[ -z "$primer_error" ]]; then
      [[ -n "$error" ]] || error="$(awk '!/^>/ && (tolower($0) ~ /error|fail|✖/ || /^\[warn\]/) { print; exit }' "$paso")"
      [[ -n "$error" ]] || error="$(tail -n 1 "$paso")"
      [[ -n "$error" ]] || error="terminó con código $codigo sin escribir nada"
      primer_error="$script: ${error:0:160}"
    fi
  fi
  {
    echo "===== $script: $resultado"
    cat "$paso"
  } >>"$registro"
  if [[ "$script" == "test" ]]; then
    conteo="$(grep -m1 -E '^[[:space:]]*Tests:?[[:space:]]' "$paso" | sed -E 's/^[[:space:]]+//' || true)"
  fi
  linea="$linea$separador$script $resultado"
  separador=" · "
done

[[ -n "$conteo" ]] && linea="$linea ($conteo)"
echo "$linea"
if [[ "$fallo" -ne 0 ]]; then
  echo "Primer error: $primer_error"
  echo "Salida completa: $registro"
  exit 1
fi
echo "Salida completa: $registro"
