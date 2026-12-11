# mtg-vtt

Table virtuelle de Magic: The Gathering.

- Dépôt public : n'y écrire aucune information sur l'infrastructure qui
  l'héberge ni sur des projets privés.
- La table se joue à la souris (ordinateur, au moins 1280 px) et au doigt :
  tablette, et téléphone **en paysage** (`lib/touch.ts`, format compact sous
  600 px de petit côté). En portrait, le téléphone demande d'être tourné.
  Toute action doit avoir un chemin sans survol, sans clic droit et sans
  clavier (la feuille de la carte, l'appui long).
- Redémarrer le serveur après un build web. Le serveur limite à 300 requêtes
  par minute (`@fastify/rate-limit`) : une série de créations de tables peut
  répondre 429.
