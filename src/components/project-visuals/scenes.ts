export function sceneFor(project: { id: string; slug: string }) {
  return scenes[project.id.startsWith('github:') ? project.slug : project.id]
}

/** Keep the drawing tied to the stable project id, never to editable titles. */
export const scenes: Record<string, string> = {
  'gh-myworld': 'terrain', 'gh-helloworld': 'editor', 'gh-airlink': 'transfer',
  'gh-afterfall': 'colony', 'gh-dressit': 'wardrobe', 'gh-melodyai': 'pitch',
  'gh-job-search': 'ranking', 'gh-swapit': 'tools', 'gh-seoboost': 'crawler',
  'gh-flymind': 'neural', 'gh-games': 'arcade', 'gh-fluidx': 'fluid',
  'gh-silicon': 'processor', 'gh-conway-gameoflife': 'life', 'gh-friday': 'voice',
  'gh-law-animations': 'balance', orca: 'calendar', 'robot-arm-portfolio': 'arm',
  'events-app': 'scaffold', 'vue-web': 'routes', pokeappvue: 'search',
  'gh-triplune': 'moon', 'gh-airlink-support': 'support', 'gh-homebrew-tap': 'package',
  'gh-ale-newport-github-io': 'routes', 'gh-catan-ai': 'arcade',
}
