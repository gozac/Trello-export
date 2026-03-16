# 🗂️ Trello Export – Micro-service Flask

Micro-service Python/Flask qui reçoit les **webhooks Trello** et exporte automatiquement les cartes déplacées vers une liste cible dans un fichier `export_trello.json`.

---

## 📋 Prérequis

- Python 3.8+
- Un compte Trello avec Clé API + Token
- Un serveur accessible publiquement (ou [ngrok](https://ngrok.com) pour le dev local)

---

## 🚀 Installation

```bash
# 1. Cloner / se placer dans le dossier
cd Trello-export

# 2. Créer un environnement virtuel
python3 -m venv venv
source venv/bin/activate

# 3. Installer les dépendances
pip install -r requirements.txt

# 4. Configurer les variables d'environnement
cp .env.example .env
# Éditer .env avec vos vraies valeurs
```

---

## ⚙️ Configuration (`.env`)

| Variable | Description |
|---|---|
| `TRELLO_KEY` | Votre clé API Trello |
| `TRELLO_TOKEN` | Votre token Trello |
| `TRELLO_BOARD_ID` | L'ID du tableau à surveiller |
| `TARGET_LIST_NAME` | Nom de la liste cible (défaut : `Terminé`) |
| `EXPORT_FILE` | Chemin du fichier JSON de sortie (défaut : `export_trello.json`) |

---

## ▶️ Lancement

```bash
source venv/bin/activate
python app.py
```

Le serveur démarre sur `http://0.0.0.0:5000`.

Pour le développement local, utilisez **ngrok** pour exposer le port :

```bash
ngrok http 5000
```

Notez l'URL publique (ex: `https://abcd1234.ngrok.io`).

---

## 🔗 Enregistrement du Webhook Trello

```bash
curl -X POST "https://api.trello.com/1/webhooks" \
  -H "Content-Type: application/json" \
  -d '{
    "key": "VOTRE_TRELLO_KEY",
    "token": "VOTRE_TRELLO_TOKEN",
    "callbackURL": "https://votre-serveur.com/trello-webhook",
    "idModel": "VOTRE_BOARD_ID",
    "description": "Webhook export cartes terminées"
  }'
```

> ⚠️ Trello envoie d'abord une requête **HEAD** sur `/trello-webhook` pour valider l'URL. Le service y répond automatiquement avec un `200 OK`.

---

## 📁 Structure du fichier JSON généré

```json
[
  {
    "id": "card_abc123",
    "name": "Implémenter la page de connexion",
    "description": "Créer le formulaire de login avec validation email/mot de passe.",
    "list": "Terminé",
    "exported_at": "2026-03-16T14:30:00.000000"
  },
  {
    "id": "card_def456",
    "name": "Corriger le bug #42",
    "description": "Le bouton 'Envoyer' ne fonctionne pas sur mobile.",
    "list": "Terminé",
    "exported_at": "2026-03-16T15:45:00.000000"
  }
]
```

Chaque nouvelle carte est **ajoutée** à la liste (append). Si une carte avec le même `id` existe déjà, elle est **mise à jour**.

---

## 🧪 Test rapide (simuler un webhook)

```bash
curl -X POST http://localhost:5000/trello-webhook \
  -H "Content-Type: application/json" \
  -d '{
    "action": {
      "type": "updateCard",
      "data": {
        "card": {
          "id": "test123",
          "name": "Ma carte de test",
          "desc": "Ceci est une description de test."
        },
        "listAfter": {
          "name": "Terminé"
        },
        "listBefore": {
          "name": "En cours"
        }
      }
    }
  }'
```

---

## 📂 Structure du projet

```
Trello-export/
├── app.py                      # Application Flask principale
├── requirements.txt            # Dépendances Python
├── .env.example                # Template des variables d'environnement
├── export_trello.json          # Fichier généré (créé automatiquement)
├── export_trello.example.json  # Exemple de structure JSON
└── README.md
```
