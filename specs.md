# JetBrains Prompt Wars — Project Specification

## 1. Project overview

JetBrains Prompt Wars is a fast-paced multiplayer party game that combines tactical robot battles, AI prompting, and interactive quizzes about JetBrains products.

The main idea is to allow players to control robots using natural-language strategies instead of directly controlling their movement or writing code. JetBrains Junie interprets the players' prompts and determines their robots' tactical actions.

The game should be visually attractive, intuitive, competitive, and accessible even to people without programming experience.

### Main requirements

- 2–4 players for the initial version, with potential support for more.
- Approximately 5 minutes per match.
- Each player participates using their own mobile phone.
- No registration or application installation required.
- JetBrains Junie is a core gameplay component.
- Offline support is desirable as an additional feature.
- Simple rules, fast interaction, and high replayability.

## 2. Lobby and character selection

One player creates a game session. The application displays a unique room code and a QR code that other players can scan to join.

Once connected, each player enters a nickname and selects a robot character.

Robot characters should be inspired by JetBrains mascots, products, and visual identity, using recognizable colors, gradients, and playful designs.

All characters initially have identical gameplay statistics. Character selection is purely cosmetic.

Once everyone is ready, the host starts the match.

## 3. Battle arena

Players compete in a small, two-dimensional, grid-based arena.

The game should contain 3–4 predefined maps with different obstacle arrangements. Maps should be relatively simple and symmetrical enough to provide fair starting positions.

Each map contains:

- Robot starting positions.
- Walkable tiles.
- Walls and obstacles.
- Optional special tiles or power-ups.

Robots can move horizontally and vertically, attack opponents, defend themselves, and retreat.

The arena is shared between all players, and everyone can observe the battle and the current health of each robot.

## 4. Prompt Builder

The Prompt Builder is the central gameplay mechanic.

Instead of manually controlling a robot or typing long prompts, players construct natural-language instructions by selecting or dragging predefined blocks from different categories.

### Category 1 — Playstyle

Defines the robot's general combat behavior.

- Aggressive
- Defensive
- Balanced
- Unpredictable

### Category 2 — Target

Defines which opponent the robot should prioritize.

- Closest enemy
- Weakest enemy
- Strongest enemy
- Specific player

### Category 3 — Weapon preference

Defines the preferred attack type.

- Frying pan
- Slingshot
- Paper airplane

The selected weapon is a preference rather than a strict restriction. Junie may select another attack if the situation requires it.

### Category 4 — Modifier

Provides additional tactical instructions.

- Keep distance
- Hide behind walls
- Retreat at low HP
- Dodge attacks
- Never retreat
- Stay in the center

Players select one block from each of the first three categories and optionally add one or two modifiers.

The application combines the selected blocks into a coherent natural-language prompt.

Example:

“Play aggressively, prioritize the weakest enemy, prefer to use a slingshot, but retreat when your health is low.”

Players should be able to modify their strategy between battle rounds without rebuilding the entire prompt.

## 5. Junie integration

Junie acts as the tactical intelligence behind each robot.

It receives:

- The player's constructed prompt.
- The current arena configuration.
- Robot positions.
- Robot health values.
- Available actions.
- Combat rules and weapon statistics.

Based on this information, Junie generates a short tactical plan for the upcoming battle round.

Junie should return structured actions rather than executable source code.

The AI should interpret the player's intentions and make tactical decisions instead of simply translating predefined blocks into fixed movement instructions.

AI latency must be minimized. The game should use short prompts, compact arena descriptions, and limited AI output.

The game should also be designed so that the underlying AI provider can eventually be replaced with a local language model for offline gameplay.

## 6. Combat mechanics

Combat uses simultaneous turn-based execution.

All players prepare their strategies at the same time. Once the planning phase is complete, their robots execute their actions simultaneously.

The battle is visually animated, including movement, projectiles, explosions, defensive effects, and damage indicators.

### Initial actions

- Move up
- Move down
- Move left
- Move right
- Approach a target
- Retreat from a target
- Attack
- Shield
- Wait

### Initial weapons

| Weapon | Damage | Range |
|---|---:|---:|
| Frying pan | 3 HP | 1 tile |
| Slingshot | 2 HP | 3 tiles |
| Paper airplane | 1 HP | 5 tiles |

The frying pan hits adjacent robots. The slingshot needs a clear path. Paper airplanes glide to the target’s starting tile and miss if the target moves that beat.

Walls block movement and ranged attacks.

All robots have access to the same basic abilities. Combat outcomes depend primarily on tactical decisions and the quality of the player's prompt.

Weapon statistics and initial health values should be adjusted during playtesting.

There should be no complex inventory, economy, energy management, or character-specific statistics in the initial version.

## 7. Brain Boost — JetBrains quiz

Approximately every 20 seconds of combat, the battle pauses and all players receive the same short quiz question about JetBrains.

Players have 7 seconds to answer.

Questions may include:

- Identifying JetBrains products.
- Recognizing product logos and mascots.
- Matching products to their purposes.
- General facts about JetBrains.
- Identifying programming tools and concepts.

The first player to submit the correct answer receives an immediate gameplay reward.

Potential rewards include:

- Hotfix — restore 2 HP.
- Firewall — block the next incoming attack.
- Refactor — gain an additional movement opportunity.
- Breakpoint — temporarily disable an opponent.
- Rollback — reverse recently received damage.

For the initial version, a simple health reward is sufficient. Additional rewards can be introduced later.

Quiz questions should be short enough to read and answer within seven seconds.

The quiz also provides an opportunity to hide some of the AI processing latency.

## 8. Match progression

A match consists of several short cycles:

1. Players build or modify their prompts.
2. Junie generates tactical plans.
3. Robots execute their plans simultaneously.
4. Combat pauses for a Brain Boost quiz.
5. The winning quiz participant receives a reward.
6. Players inspect the updated battlefield and modify their strategies.
7. The next cycle begins.

The exact phase duration should be determined through testing, with approximately five minutes as the target match duration.

The match ends when only one robot remains alive or the time limit is reached.

If multiple robots survive, the robot with the highest remaining HP wins.

The final screen displays the winner, player rankings, damage statistics, and quiz performance.

## 9. Game design principles

- Players should understand the basic rules within seconds.
- Prompt construction must feel like gameplay, not filling out a form.
- Junie must be an essential component of tactical decision-making.
- Players should have opportunities to adapt their strategies throughout the match.
- AI processing should not create long interruptions.
- The game should prioritize fun and visual feedback over complex simulation.
- All players should remain engaged throughout the match whenever possible.
- The visual identity should be playful, modern, and inspired by JetBrains.

## 10. MVP scope

The first playable version should include:

- Multiplayer lobby with QR code and room code.
- Robot selection.
- At least two playable characters.
- 3–4 predefined maps.
- Category-based Prompt Builder.
- Junie-generated tactical plans.
- Simultaneous robot combat.
- Three attack types and basic defense.
- JetBrains quiz questions with HP rewards.
- Match timer and winner screen.

Advanced animations, additional abilities, local AI models, sound effects, and more characters should be considered extensions rather than initial requirements.
