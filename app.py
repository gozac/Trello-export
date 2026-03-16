import os
import json
import logging
from datetime import datetime

from flask import Flask, request, jsonify, render_template
from werkzeug.utils import secure_filename
from dotenv import load_dotenv

# ── Configuration ────────────────────────────────────────────────────────────

load_dotenv()

CONFIG = {
    "TRELLO_KEY": os.getenv("TRELLO_KEY", ""),
    "TRELLO_TOKEN": os.getenv("TRELLO_TOKEN", ""),
    "TRELLO_BOARD_ID": os.getenv("TRELLO_BOARD_ID", ""),
    "TARGET_LIST_NAME": os.getenv("TARGET_LIST_NAME", "Terminé"),
    "EXPORT_FILE": os.getenv("EXPORT_FILE", "export_trello.json"),
}

# ── Application Flask ────────────────────────────────────────────────────────

app = Flask(__name__)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)

# ── Webhook event log (in-memory) ────────────────────────────────────────────
webhook_logs: list[dict] = []
MAX_LOGS = 200

def add_log(log_type: str, message: str) -> None:
    """Ajoute une entrée au journal webhook en mémoire."""
    webhook_logs.append({
        "time": datetime.now().isoformat(),
        "type": log_type,
        "message": message,
    })
    if len(webhook_logs) > MAX_LOGS:
        webhook_logs.pop(0)

# ── Helpers ──────────────────────────────────────────────────────────────────


def load_export_file() -> list:
    """Charge le fichier JSON existant ou renvoie une liste vide."""
    path = CONFIG["EXPORT_FILE"]
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list):
                    return data
        except (json.JSONDecodeError, IOError) as exc:
            logger.warning("Fichier %s illisible, réinitialisation : %s", path, exc)
    return []


def save_export_file(data: list) -> None:
    """Sauvegarde la liste dans le fichier JSON (écriture atomique)."""
    path = CONFIG["EXPORT_FILE"]
    tmp_path = path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, path)          # remplacement atomique
    logger.info("Fichier %s mis à jour (%d entrées).", path, len(data))


def extract_card_entry(card: dict, list_name: str) -> dict:
    """Construit l'entrée à stocker à partir des données de la carte."""
    return {
        "id": card.get("id", ""),
        "name": card.get("name", ""),
        "description": card.get("desc", ""),
        "list": list_name,
        "exported_at": datetime.now().isoformat(),
    }


# ── Routes ───────────────────────────────────────────────────────────────────

def _mask(value: str) -> str:
    """Masque une valeur sensible pour l'affichage."""
    if not value:
        return "⚠️ Non configuré"
    if len(value) <= 8:
        return "••••••••"
    return value[:4] + "•" * (len(value) - 8) + value[-4:]


@app.route("/", methods=["GET"])
def index():
    """Dashboard – Interface graphique."""
    config_display = {
        "key_masked": _mask(CONFIG["TRELLO_KEY"]),
        "token_masked": _mask(CONFIG["TRELLO_TOKEN"]),
        "board_id": CONFIG["TRELLO_BOARD_ID"],
        "target_list": CONFIG["TARGET_LIST_NAME"],
        "export_file": CONFIG["EXPORT_FILE"],
        "port": 5002,
    }
    return render_template("dashboard.html", config=config_display)


# ── API REST ─────────────────────────────────────────────────────────────────

@app.route("/api/cards", methods=["GET"])
def api_get_cards():
    """Retourne toutes les cartes exportées."""
    return jsonify({"cards": load_export_file()}), 200


@app.route("/api/cards/<card_id>", methods=["DELETE"])
def api_delete_card(card_id):
    """Supprime une carte par son ID."""
    entries = load_export_file()
    new_entries = [e for e in entries if e["id"] != card_id]
    if len(new_entries) == len(entries):
        return jsonify({"error": "Carte introuvable"}), 404
    save_export_file(new_entries)
    add_log("export", f"Carte {card_id} supprimée manuellement")
    return jsonify({"deleted": True}), 200


@app.route("/api/cards", methods=["DELETE"])
def api_delete_all_cards():
    """Supprime toutes les cartes."""
    save_export_file([])
    add_log("export", "Toutes les cartes ont été supprimées")
    return jsonify({"deleted": True}), 200


@app.route("/api/logs", methods=["GET"])
def api_get_logs():
    """Retourne le journal des événements webhook."""
    return jsonify({"logs": webhook_logs}), 200


@app.route("/api/logs", methods=["DELETE"])
def api_clear_logs():
    """Vide le journal des événements."""
    webhook_logs.clear()
    return jsonify({"cleared": True}), 200


@app.route("/api/report", methods=["GET"])
def api_report():
    """Retourne les cartes regroupées par semaine ISO pour un rapport."""
    from collections import defaultdict

    cards = load_export_file()
    year_filter = request.args.get("year")
    groups = defaultdict(list)

    for card in cards:
        try:
            d = datetime.fromisoformat(card["exported_at"])
        except (ValueError, KeyError):
            continue

        if year_filter and str(d.year) != year_filter:
            continue

        iso = d.isocalendar()
        key = f"{iso[0]}-W{iso[1]:02d}"
        groups[key].append(card)

    result = []
    for key in sorted(groups.keys(), reverse=True):
        result.append({
            "period": key,
            "count": len(groups[key]),
            "cards": groups[key],
        })

    return jsonify({"report": result, "total": len(cards)}), 200


# ── Import Trello Board Export ───────────────────────────────────────────────

@app.route("/api/import", methods=["POST"])
def api_import_trello():
    """
    Importe un fichier JSON d'export de board Trello.

    Filtre uniquement les actions dont data.old.due == null (tâches auxquelles
    on vient d'assigner une date d'échéance pour la première fois).
    Enrichit chaque carte avec sa description depuis le tableau « cards ».
    Dédoublonne par ID de carte (garde la plus récente action).
    """

    # ── Récupérer le fichier ─────────────────────────────────────────
    if "file" not in request.files:
        return jsonify({"error": "Aucun fichier envoyé"}), 400

    file = request.files["file"]
    if not file or not file.filename:
        return jsonify({"error": "Fichier vide"}), 400

    if not file.filename.lower().endswith(".json"):
        return jsonify({"error": "Le fichier doit être au format .json"}), 400

    try:
        raw = json.load(file)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        return jsonify({"error": f"JSON invalide : {exc}"}), 400

    # ── Construire un index des cartes complètes (pour la description) ──
    full_cards = {c["id"]: c for c in raw.get("cards", []) if "id" in c}
    board_name = raw.get("name", "Import")

    # ── Filtrer les actions : data.old.due == null ───────────────────
    actions = raw.get("actions", [])
    matched_actions = [
        a for a in actions
        if "old" in a.get("data", {})
        and a["data"]["old"].get("due") is None
        and "card" in a.get("data", {})
    ]

    if not matched_actions:
        return jsonify({
            "error": "Aucune action correspondante trouvée (data.old.due=null)",
            "total_actions": len(actions),
        }), 400

    # ── Option : uniquement les cartes archivées ───────────────────
    archived_only = request.form.get("archived_only", "false").lower() == "true"

    # ── Dédoublonner par carte (garder la plus récente) ──────────────
    seen: dict[str, dict] = {}
    for action in sorted(matched_actions, key=lambda a: a.get("date", "")):
        card_data = action["data"]["card"]
        card_id = card_data["id"]
        full = full_cards.get(card_id, {})
        list_name = action["data"].get("list", {}).get("name", "")
        is_archived = full.get("closed", False)

        # Description de base
        description = full.get("desc", card_data.get("desc", ""))

        # Si externalSource est non null, ajouter l'URL du premier attachment
        if full.get("externalSource"):
            attachments = full.get("attachments", [])
            if attachments:
                ext_url = attachments[0].get("url", "")
                if ext_url:
                    description = f"{description}\n\n🔗 Source : {ext_url}".strip()

        seen[card_id] = {
            "id": card_id,
            "name": card_data.get("name", full.get("name", "")),
            "description": description,
            "list": list_name,
            "exported_at": action.get("date", datetime.now().isoformat()),
            "source": board_name,
            "is_archived": is_archived,
        }

    # Filtrer si uniquement les cartes archivées
    if archived_only:
        seen = {k: v for k, v in seen.items() if v.get("is_archived")}

    imported_cards = list(seen.values())

    # ── Fusionner avec les cartes existantes (sans doublons) ─────────
    existing = load_export_file()
    existing_ids = {e["id"] for e in existing}

    new_count = 0
    updated_count = 0
    for card in imported_cards:
        if card["id"] in existing_ids:
            existing = [e for e in existing if e["id"] != card["id"]]
            updated_count += 1
        else:
            new_count += 1
        existing.append(card)

    save_export_file(existing)

    msg = (
        f"Import « {board_name} » : {len(imported_cards)} cartes traitées "
        f"({new_count} nouvelles, {updated_count} mises à jour)"
    )
    add_log("export", msg)
    logger.info("✅ %s", msg)

    return jsonify({
        "imported": True,
        "board": board_name,
        "total_actions": len(actions),
        "matched_actions": len(matched_actions),
        "unique_cards": len(imported_cards),
        "new": new_count,
        "updated": updated_count,
        "cards": imported_cards,
    }), 200


@app.route("/api/import/preview", methods=["POST"])
def api_import_preview():
    """
    Prévisualise un import sans modifier les données.
    Renvoie la liste des cartes qui seraient importées.
    """

    if "file" not in request.files:
        return jsonify({"error": "Aucun fichier envoyé"}), 400

    file = request.files["file"]
    if not file or not file.filename:
        return jsonify({"error": "Fichier vide"}), 400

    try:
        raw = json.load(file)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        return jsonify({"error": f"JSON invalide : {exc}"}), 400

    full_cards = {c["id"]: c for c in raw.get("cards", []) if "id" in c}
    board_name = raw.get("name", "Import")

    # ── Option : uniquement les cartes archivées ───────────────────
    archived_only = request.form.get("archived_only", "false").lower() == "true"

    actions = raw.get("actions", [])
    matched = [
        a for a in actions
        if "old" in a.get("data", {})
        and a["data"]["old"].get("due") is None
        and "card" in a.get("data", {})
    ]

    # Dédoublonner
    seen: dict[str, dict] = {}
    for action in sorted(matched, key=lambda a: a.get("date", "")):
        card_data = action["data"]["card"]
        card_id = card_data["id"]
        full = full_cards.get(card_id, {})
        list_name = action["data"].get("list", {}).get("name", "")
        is_archived = full.get("closed", False)

        # Description de base
        description = full.get("desc", card_data.get("desc", ""))

        # Si externalSource est non null, ajouter l'URL du premier attachment
        if full.get("externalSource"):
            attachments = full.get("attachments", [])
            if attachments:
                ext_url = attachments[0].get("url", "")
                if ext_url:
                    description = f"{description}\n\n🔗 Source : {ext_url}".strip()

        seen[card_id] = {
            "id": card_id,
            "name": card_data.get("name", full.get("name", "")),
            "description": description,
            "list": list_name,
            "exported_at": action.get("date", ""),
            "is_archived": is_archived,
        }

    # Filtrer si uniquement les cartes archivées
    if archived_only:
        seen = {k: v for k, v in seen.items() if v.get("is_archived")}

    # Vérifier ce qui est nouveau vs existant
    existing_ids = {e["id"] for e in load_export_file()}
    cards = list(seen.values())
    for c in cards:
        c["is_new"] = c["id"] not in existing_ids

    # Listes uniques
    lists = sorted(set(c["list"] for c in cards if c["list"]))

    return jsonify({
        "board": board_name,
        "total_actions": len(actions),
        "matched_actions": len(matched),
        "unique_cards": len(cards),
        "new_cards": sum(1 for c in cards if c["is_new"]),
        "existing_cards": sum(1 for c in cards if not c["is_new"]),
        "archived_cards": sum(1 for c in cards if c.get("is_archived")),
        "archived_only": archived_only,
        "lists": lists,
        "cards": cards,
    }), 200


@app.route("/trello-webhook", methods=["HEAD", "POST"])
def trello_webhook():
    """
    Endpoint recevant les notifications Webhook de Trello.

    • HEAD → Répond 200 (validation initiale du webhook par Trello).
    • POST → Traite le payload ; exporte la carte si elle est déplacée
             vers la liste cible (TARGET_LIST_NAME).
    """

    # ── HEAD : validation Trello ─────────────────────────────────────────
    if request.method == "HEAD":
        logger.info("Requête HEAD reçue – validation du webhook OK.")
        add_log("head", "Validation du webhook (HEAD)")
        return "", 200

    # ── POST : traitement du payload ─────────────────────────────────────
    payload = request.get_json(silent=True)
    if not payload:
        logger.warning("Payload vide ou JSON invalide.")
        add_log("error", "Payload vide ou JSON invalide")
        return jsonify({"error": "Payload invalide"}), 400

    action = payload.get("action", {})
    action_type = action.get("type", "")

    # On ne s'intéresse qu'aux déplacements de carte (updateCard)
    if action_type != "updateCard":
        logger.info("Action ignorée : %s", action_type)
        add_log("ignored", f"Action ignorée : {action_type}")
        return jsonify({"ignored": True, "reason": f"type={action_type}"}), 200

    # Vérifie qu'il s'agit bien d'un changement de liste
    data = action.get("data", {})
    list_after = data.get("listAfter")
    if not list_after:
        logger.info("updateCard sans changement de liste, ignoré.")
        add_log("ignored", "updateCard sans changement de liste")
        return jsonify({"ignored": True, "reason": "no listAfter"}), 200

    list_name = list_after.get("name", "")
    target = CONFIG["TARGET_LIST_NAME"]

    if list_name != target:
        logger.info(
            "Carte déplacée vers « %s » (cible : « %s ») → ignoré.",
            list_name,
            target,
        )
        add_log("ignored", f"Carte déplacée vers « {list_name} » (cible : « {target} »)")
        return jsonify({"ignored": True, "reason": f"list={list_name}"}), 200

    # ── Export de la carte ───────────────────────────────────────────────
    card = data.get("card", {})
    entry = extract_card_entry(card, list_name)

    entries = load_export_file()

    # Évite les doublons (même id de carte)
    if any(e["id"] == entry["id"] for e in entries):
        logger.info("Carte %s déjà exportée, mise à jour.", entry["id"])
        entries = [e for e in entries if e["id"] != entry["id"]]

    entries.append(entry)
    save_export_file(entries)

    logger.info("✅ Carte exportée : %s – « %s »", entry["id"], entry["name"])
    add_log("export", f"Carte exportée : « {entry['name']} » ({entry['id']})")
    return jsonify({"exported": True, "card": entry}), 200


# ── Point d'entrée ───────────────────────────────────────────────────────────

if __name__ == "__main__":
    missing = [k for k in ("TRELLO_KEY", "TRELLO_TOKEN", "TRELLO_BOARD_ID")
               if not CONFIG[k]]
    if missing:
        logger.warning(
            "⚠️  Variables manquantes : %s – le webhook fonctionnera "
            "mais l'enregistrement curl nécessite ces valeurs.", ", ".join(missing)
        )

    app.run(host="0.0.0.0", port=5002, debug=True)
