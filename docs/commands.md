# Commands Documentation

> Commands can be executed via Discord or In-Game Team Chat. To be able to run Slash Commands in Discord, you need to be part of the designated Discord Role for the bot. If no role is set for the bot then everyone should be able to use the Slash Commands by default. To be able to run In-Game Commands, you need to be in the same In-Game Team as the hoster. In-Game Commands can only be run from Team Chat, not global chat. You can also run In-Game commands from the Discord Text-Channel `commands`.

- [Discord Slash Commands](commands.md#discord-slash-commands)
- [In-Game Commands](commands.md#in-game-commands)

# Discord Slash Commands

Slash Command | Description
------------- | -----------
[**/alarm**](commands.md#alarm) | Operations on Smart Alarms.
[**/alias**](commands.md#alias) | Create an alias for a command/sequence of characters.
[**/blacklist**](commands.md#blacklist) | Blacklist a user from using the bot.
[**/camera**](commands.md#camera) | Take a picture from a CCTV camera, drone or turret.
[**/cctv**](commands.md#cctv) | Posts CCTV codes for a monument.
[**/craft**](commands.md#craft) | Display the cost to craft an item.
[**/credentials**](commands.md#credentials) | Set/Clear the Credentials for the user account.
[**/decay**](commands.md#decay) | Display the decay time of an item.
[**/despawn**](commands.md#despawn) | Look up a dropped item’s default despawn time.
[**/help**](commands.md#help) | Display help message.
[**/item**](commands.md#item) | Get the details of an item.
[**/leader**](commands.md#leader) | Give or take the leadership from/to a team member.
[**/map**](commands.md#map) | Get the currently connected server map image.
[**/market**](commands.md#market) | Search orders received in Rust+ vending markers.
[**/players**](commands.md#players) | Search online players and check Rust+ team status.
[**/recycle**](commands.md#recycle) | Display the output of recycling an item.
[**/research**](commands.md#research) | Display the cost to research an item.
[**/reset**](commands.md#reset) | Reset Discord channels.
[**/role**](commands.md#role) | Manage the roles that can use the bot, per channel if needed, and the admin roles.
[**/stack**](commands.md#stack) | Look up the default stack size of an item.
[**/storagemonitor**](commands.md#storagemonitors) | Operations on Storage Monitors.
[**/switch**](commands.md#switch) | Operations on Smart Switches.
[**/upkeep**](commands.md#upkeep) | Get the upkeep cost of an item.
[**/uptime**](commands.md#uptime) | Display uptime of the bot and server.
[**/voice**](commands.md#voice) | Operations on Voice Feature.
[**/web**](commands.md#web) | Access to the team timeline web page.


## **/alarm**

> **Operations on Smart Alarms.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`edit` | &nbsp; | Edit the properties of a Smart Alarm. | &nbsp;
&nbsp; | `id` | The ID of the Smart Alarm. | `True`
&nbsp; | `image` | Set the image that best represent the Smart Alarm. | `True`

![Discord Slash Command alarm Image](images/slash_commands/alarms_edit.png)


## **/alias**

> **Create an alias for a command/sequence of characters.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`add` | &nbsp; | Add an alias. | &nbsp;
&nbsp; | `alias` | The alias to use. | `True`
&nbsp; | `value` | The command/sequence of characters. | `True`
`remove` | &nbsp; | Remove an alias. | &nbsp;
&nbsp; | `index` | The index of the alias to remove. | `True`
`show` | &nbsp; | Show all registered aliases. | &nbsp;

![Discord Slash Command alias Image](images/slash_commands/alias.png)


## **/blacklist**

> **Blacklist a user from using the bot.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`add` | &nbsp; | Add user to the blacklist. | &nbsp;
&nbsp; | `discord_user` | The discord user. | `False`
&nbsp; | `steamid` | The steamid of the user. | `False`
`remove` | &nbsp; | Remove user from the blacklist. | &nbsp;
&nbsp; | `discord_user` | The discord user. | `False`
&nbsp; | `steamid` | The steamid of the user. | `False`
`show` | &nbsp; | Show blacklisted users. | &nbsp;

![Discord Slash Command blacklist Image](images/slash_commands/blacklist.png)


## **/camera**

> **Take a picture from a CCTV camera, drone or turret.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
&nbsp; | `id` | The identifier set on the camera in the game. | `True`
&nbsp; | `server` | The paired Rust server. | `False`

Rust+ shows cameras only to an account that is not playing on the server. The bot tries every paired account until one is accepted. Monument cameras cannot be viewed through Rust+. The picture is a simple ray image, not the HD view of the Rust+ app.


## **/cctv**

> **Posts CCTV codes for a monument.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
&nbsp; | `monument` | Rust monument. | `True`

![Discord Slash Command monument Image](images/slash_commands/cctv.png)


## **/craft**

> **Display the cost to craft an item.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
&nbsp; | `name` | The name of the item to craft. | `False`
&nbsp; | `id` | The id of the item to craft. | `False`
&nbsp; | `quantity` | Number of times to craft the recipe (defaults to 1). | `False`

![Discord Slash Command craft Image](images/slash_commands/craft.png)


## **/credentials**

> **Add/Remove the Credentials for the user account.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`add` | &nbsp; | Add Credentials to this Discord server. | &nbsp;
&nbsp; | `gcm_android_id` | GCM Android ID. | `True`
&nbsp; | `gcm_security_token` | GCM Security Token. | `True`
&nbsp; | `steam_id` | Steam ID. | `True`
&nbsp; | `issued_date` | Issued date of the credentials. | `True`
&nbsp; | `expire_date` | Expire date of the credentials. | `True`
&nbsp; | `rustplus_auth_token` | Rust+ login token for the Facepunch relay. | `False`
`remove` | &nbsp; | Remove your credentials from this Discord server. | &nbsp;
&nbsp; | `steam_id` | Steam ID. | `True`
`info` | &nbsp; | Show your registered credentials and their associated Discord servers. | &nbsp;
`list` | &nbsp; | List credentials for this Discord server (administrator). | &nbsp;
`news` | &nbsp; | Show the preferred and currently selected Rust news receiver (administrator). | &nbsp;
&nbsp; | `steam_id` | Choose a server member’s unexpired Steam account or enter `auto`. | `False`

Credentials work only in the Discord servers where you ran `/credentials add`. Servers and devices you pair in game show up there and nowhere else. To use the same account in another Discord server, run the command there too.

In automatic mode, news uses the member account whose credentials expire last. A saved preference takes priority whenever eligible. If it expires or its owner leaves, the bot uses automatic selection until the preferred account is eligible again.

![Discord Slash Command credentials Image](images/slash_commands/credentials.png)


## **/decay**

> **Estimate decay time for an item, building block or vehicle. Times use bundled RustLabs data and assume decay is active.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
&nbsp; | `name` | Item name or short name, building block name, or vehicle name. | `False`
&nbsp; | `id` | The id of the item. | `False`
&nbsp; | `hp` | Current HP from zero to maximum. Defaults to full health. | `False`

![Discord Slash Command decay Image](images/slash_commands/decay.png)


## **/despawn**

Look up the default despawn time for a dropped item in the bundled RustLabs data. Select `name` for an item name or short name, or `id` for its numeric item ID.

`/despawn name:Torch` returns 30 seconds. Servers can configure different durations.


## **/help**

> Display help message.

![Discord Slash Command help Image](images/slash_commands/help.png)


## **/item**

Use `/item name:Assault Rifle`, `/item name:rifle.ak` or `/item id:1545779598` to see the same item card. The bot uses the bundled RustLabs tables and works without a paired server.

The card shows available values for HP, decay, despawn, stack size, upkeep, crafting ingredients, standard recycler yields and research costs in scrap. A percentage beside a recycler output is the chance of receiving that output.

Building blocks and vehicles also support lookup by name. For example, `/item name:Stone Wall` shows its HP, decay time and upkeep cost. When a vehicle and an inventory item share a name, use the numeric ID for the inventory item.

Use `/item name:Stone Wall detail:durability filter:pickaxe` for the listed tool quantity, side, time and resource costs. On inventory items, the durability view also shows the game's maximum condition when applicable. Use `/item name:furnace detail:smelting` for furnace recipes, or `/item name:metal.ore detail:smelting` to find furnaces that accept the material. Large result sets include a full text attachment.

The repository checks the public Rust Dedicated Server depot daily for item IDs, names, descriptions, stack sizes and maximum condition. A changed catalog reaches an installed bot on its next code update, build and restart. To import an installed server's files yourself, run `node scripts/process_items.js "/path/to/RustDedicated/Bundles/items"`. Add `--check` to report pending changes without writing. The importer retains retired IDs for older inventories and rejects incomplete imports covering less than 90% of known IDs.

The game item JSON does not include the tool-versus-target tables or furnace recipes. Those views use the bundled RustLabs snapshots (durability data last updated September 2024, smelting November 2023). On 1 December 2026 the public furnace page listed seven smelting rows and the bundled furnace table contained eight. For manual comparison, build the bot and run `node scripts/process_rustlabs.js`. On a successful crawl it writes candidate tables to `temp/rustlabs-import/`. HTTP or markup failures leave the bundled tables intact. [Rust Dedicated Server](https://wiki.facepunch.com/rust/Creating-a-server) · [RustLabs furnace table](https://wiki.rustclash.com/item/furnace)

![Discord Slash Command item Image](images/slash_commands/item.png)


## **/leader**

> **Give or take the leadership from/to a team member.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
&nbsp; | `member` | The name of the team member. | `True`

![Discord Slash Command leader Image](images/slash_commands/leader.png)


## **/map**

> **Get the currently connected server map image.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`all` | &nbsp; | Get the map including both monument names and markers. | &nbsp;
`clean` | &nbsp; | Get the clean map. | &nbsp;
`monuments`| &nbsp; | Get the map including monument names. | &nbsp;
`markers` | &nbsp; | Get the map including markers. | &nbsp;

![Discord Slash Command map Image](images/slash_commands/map.png)


## **/market**

Search the latest successful Rust+ marker update for in-stock trades. Official servers stopped sending vending markers in the [Power Trip update](https://rust.facepunch.com/news/power-trip). An empty marker feed cannot establish whether a shop exists. To see the inventory of your own vending machine, attach and pair a Storage Monitor and open its Discord card. That card shows item quantities. Trade prices come from vending markers.

`/market search order:sell name:Thompson` searches the items shops offer. Use `buy` for items shops accept as payment or `all` (default) for either side. Enter an item name, shortname, or signed item ID. Results include the grid or coordinates, the offered and requested quantities, stock, and any reported non-default price or quantity modifiers. Discord shows the first eight matches and the number remaining.


## **/players**

The selected Rust server supplies its population and the online/offline status of your team. Choose a server in the servers channel when several are paired.

| Command | Result |
| --- | --- |
| `/players name` | Show online players. Use `name` for a partial name match or `status` to include offline teammates. |
| `/players playerid` | Find an exact BattleMetrics player ID in the public online roster. |
| `/players history` | Show the most recently observed public players on the selected server. Search with `name` (including previous names) or use `playerid` to see one record. |
| `/players link` / `/players unlink` | As a bot administrator, set or remove the selected Rust server’s BattleMetrics server ID. |

To search beyond your team, set `RPP_BATTLEMETRICS_TOKEN` in the bot environment, restart the bot, then use `/players link`. The token needs BattleMetrics API access. Both search subcommands also accept a one-time `battlemetricsid` server override. Results are scoped to the source shown. Server population can exceed the number of public names. Offline status is available for Rust+ teammates.

With a configured token, linked servers share the 60-second tracker poll, even when no tracker cards exist. History starts with the first successful observation. The bot counts online time between consecutive public sightings up to 90 seconds apart and records when IDs appear, disappear or change names. Observation times are in UTC. A missing name does not establish that a player logged out. Each server keeps currently listed players and its 100 most recently updated former players, with up to 100 changes per player. Unlinking stops collection. Linking the same ID resumes its saved history, while linking a different ID starts a new history for that Rust server.

## **/recycle**

Use `/recycle name:Assault Rifle quantity:10` to look up an item by display name or short name. You can also pass its signed numeric `id`. The default is one item in a standard recycler. Select `safe-zone-recycler` or `shredder` under `recycler-type` to use its own yield table.

The first field shows one pass for one item, including the chance of each output. The second shows the average total after recycling intermediate components in the same machine for the full quantity. For example, one rifle has a 60% chance to return a Rifle Body in the standard recycler and a 40% chance in the safe-zone recycler. Actual runs can vary. Low Grade Fuel is kept when produced by another item. Looking up the fuel itself shows what it yields.

![Discord Slash Command recycle Image](images/slash_commands/recycle.png)


## **/research**

Look up an item by name, short name or numeric ID using the bundled RustLabs data. No paired server is required.

For example, `/research name:arrow.fire` shows that Fire Arrow costs 20 scrap at the research table. On the Tier 1 tech tree, unlocking Fire Arrow itself costs 22 scrap. The full path to it costs 730 scrap including that unlock. An item with only a research table cost in the data shows a single line.

![Discord Slash Command research Image](images/slash_commands/research.png)


## **/reset**

> **Reset Discord channels.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`discord` | &nbsp; | Reset discord channels. | &nbsp;
`information` | &nbsp; | Reset information channel. | &nbsp;
`servers` | &nbsp; | Reset servers channel. | &nbsp;
`settings` | &nbsp; | Reset settings channel. | &nbsp;
`switches` | &nbsp; | Reset switches channels. | &nbsp;
`alarms` | &nbsp; | Reset alarms channel. | &nbsp;
`storagemonitors` | &nbsp; | Reset storagemonitors channel. | &nbsp;
`trackers` | &nbsp; | Reset trackers channel. | &nbsp;

![Discord Slash Command reset Image](images/slash_commands/reset.png)


## **/role**

> **Manage the roles that can use the bot, per channel if needed, and the admin roles.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`add` | &nbsp; | Add a role. | &nbsp;
&nbsp; | `type` | `Roles` can see the channels and use the bot, `Admins` can also see the servers and settings channels and manage the bot. | `True`
&nbsp; | `role` | The role. | `True`
`remove` | &nbsp; | Remove a role. Same options as `add`. | &nbsp;
`clear` | &nbsp; | Remove all roles of a `type`. Without roles everyone can use the bot. | &nbsp;
`list` | &nbsp; | List all configured roles. | &nbsp;
`channel add` | &nbsp; | Add a role to one channel. | &nbsp;
&nbsp; | `channel` | The channel. | `True`
&nbsp; | `role` | The role. | `True`
`channel remove` | &nbsp; | Remove a role from one channel. Same options as `channel add`. | &nbsp;
`channel clear` | &nbsp; | Remove the own roles of a `channel`, so the general roles apply again. | &nbsp;

A channel with its own roles is visible only to those roles and to admins. A general role alone does not open it. Its own roles can use the buttons in it. Slash commands still need a general role, or a role of the `commands` channel when they are used there. The servers and settings channels are for admins only.


## **/stack**

Look up the default limit for one inventory slot in the bundled RustLabs data. Use an item name or short name with `name`, or a signed numeric item ID with `id`. No paired server is required.

For example, `/stack id:-151838493` returns 1000 for Wood and `/stack name:Rope` returns 50 ft.


## **/storagemonitors**

> **Operations on Storage Monitors.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`edit` | &nbsp; | Edit the properties of a Storage Monitor. | &nbsp;
&nbsp; | `id` | The ID of the Storage Monitor. | `True`
&nbsp; | `image` | Set the image that best represent the Storage Monitor. | `True`

![Discord Slash Command storagemonitor Image](images/slash_commands/storagemonitor.png)


## **/switch**

> **Operations on Smart Switches.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`edit` | &nbsp; | Edit the properties of a Smart Switch. | &nbsp;
&nbsp; | `id` | The ID of the Smart Switch. | `True`
&nbsp; | `image` | Set the image that best represent the Smart Switch. | `True`

![Discord Slash Command switch Image](images/slash_commands/switch.png)


## **/upkeep**

Look up the upkeep materials for one item or building block in the bundled RustLabs data. Use a display name or short name with `name`, or a numeric item ID with `id`. No server pairing is required.

For example, `/upkeep name:Stone Wall` returns 30–100 Stones. For an Elevator, the listed cost is 1 High Quality Metal and 20–67 Metal Fragments.

![Discord Slash Command upkeep Image](images/slash_commands/upkeep.png)


## **/uptime**

> **Display uptime of the bot and server.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`bot` | &nbsp; | Time since the bot first became ready in Discord. | &nbsp;
`server` | &nbsp; | Time since the latest Rust+ connection to the selected server. Shows offline while disconnected. | &nbsp;

![Discord Slash Command uptime Image](images/slash_commands/uptime.png)

## **/voice**

> **Operations on Voice Feature.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`join` | &nbsp; | Bot Joins a Voicechannel. | &nbsp;
`leave` | &nbsp; | Bot Leaves a Voicechannel. | &nbsp;

![Discord Slash Command uptime Image](images/slash_commands/voice.png)

## **/web**

> **Access to the team timeline web page for this Discord server.**

Subcommand | Options | Description | Required
---------- | ------- | ----------- | --------
`password` | `password` | Set the code people need to open the page. Administrators only. Everyone has to log in again. | Yes
`link` | &nbsp; | Show the address of the page. | &nbsp;
`disable` | &nbsp; | Remove the code, so nobody can open the page. Administrators only. | &nbsp;

The page replays where team members were on the map. The bot host turns it on, see [Team timeline](../README.md#team-timeline). While no code is set, the bot explains the setup once in the `commands` channel. Each Discord server has its own code, and a login only shows that server's data. A browser stays logged in for 30 days. Five wrong codes pause an address for five minutes, and after 20 wrong codes the code is discarded and the Discord server is notified.


# In-Game Commands

In-Game Command | Description
--------------- | -----------
[**afk**](commands.md#afk) | Get the currently afk players in your team.
[**alive**](commands.md#alive) | Get the player with the longest time alive.
[**cargo**](commands.md#cargo) | Get information about CargoShip (Location, time till enters egress stage, time since last on map).
[**chinook**](commands.md#chinook) | Get information about Chinook 47 (Location, time since last on map).
[**connection/connections**](commands.md#connectionconnections) | Get recent connection events.
[**craft**](commands.md#craft-ingame) | Display the cost to craft an item.
[**death/deaths**](commands.md#deathdeaths) | Get recent death events.
[**decay**](commands.md#decay-ingame) | Display the decay time of an item.
[**despawn**](commands.md#despawn-ingame) | Look up a dropped item’s default despawn time.
[**events**](commands.md#events) | Get recent events.
[**heli**](commands.md#heli) | Get information about Patrol Helicopter (Location, time since last downed, time since last on map).
[**large**](commands.md#large) | Get information about Large Oil Rig (Time till crate unlocks, time since last trigger).
[**leader**](commands.md#leader-1) | Give/Take the Team Leadership.
[**marker**](commands.md#marker) | Set custom markers anywhere on the map.
[**market**](commands.md#market-ingame) | Search received vending orders from team chat.
[**monument**](commands.md#monument) | Find the closest named monument to your current position.
[**mute**](commands.md#mute) | Mute the bot from the In-Game Team Chat.
[**note/notes**](commands.md#notenotes) | Create notes about meaningful things.
[**offline**](commands.md#offline) | Get the currently offline players in your team.
[**online**](commands.md#online) | Get the currently online players in your team.
[**player/players**](commands.md#playerplayers) | Search online players by name.
[**pop**](commands.md#pop) | Get the current population of the server including queue size and max population.
[**prox**](commands.md#prox) | Get the distance to the three closest teammates.
[**recycle**](commands.md#recycle-ingame) | Display the output of recycling an item.
[**research**](commands.md#research-ingame) | Display the cost to research an item.
[**send**](commands.md#send) | Send a message to a discord user.
[**small**](commands.md#small) | Get information about Small Oil Rig (Time till crate unlocks, time since last trigger).
[**stack**](commands.md#stack-ingame) | Look up the default stack size of an item.
[**steamid**](commands.md#steamid) | Get the steamid of a teammate.
[**team**](commands.md#team) | Get the names of all members in the team.
[**time**](commands.md#time) | Get the current time In-Game and time till day/night.
[**timer**](commands.md#timer) | Set custom timers that will notify whenever the timer have expired.
[**tr**](commands.md#tr) | Translate a text to another language.
[**trf**](commands.md#trf) | Translate a text from one language to another.
[**tts**](commands.md#tts) | Send a Text-To-Speech message to the Discord teamchat channel.
[**unmute**](commands.md#unmute) | Unmute the bot from the In-Game Team Chat.
[**upkeep**](commands.md#upkeep-ingame) | Get the upkeep time of all connected tool cupboard monitors.
[**uptime**](commands.md#uptime-ingame) | Display uptime of the bot and server.
[**vendor**](commands.md#vendor) | Get information about the Traveling Vendor (Current Location, Time since last vendor)
[**wipe**](commands.md#wipe) | Get the time since it was wiped.



## **afk**

> **Get the currently afk players in your team.** Definition of AFK for this command is inactivity (No change in XY-coordinate) for more than 5 minutes.
<br>Command: `!afk`

![In-Game Command afk Image](images/ingame_commands/afk_ingame.png)


## **alive**

> **Get the player with the longest time alive or the alive time of a teammate.**
<br>Command: `!alive`
<br>Command: `!alive Alle`

![In-Game Command alive Image](images/ingame_commands/alive_ingame.png)


## **cargo**

> **Get information about CargoShip (Location, time till enters egress stage, time since last on map).**
<br>Command: `!cargo`

![In-Game Command cargo Image](images/ingame_commands/cargo_ingame.png)


## **chinook**

> **Get information about Chinook 47 (Location, time since last on map).**
<br>Command: `!chinook`

![In-Game Command chinook Image](images/ingame_commands/chinook_ingame.png)


## **connection/connections**

> **Get recent connection events of the team or from a specific teammate.**
<br>Command: `!connections`
<br>Command: `!connection Alle`

![In-Game Command connection Image](images/ingame_commands/connection_ingame.png)


## **craft ingame**

> **Look up recipe costs and time by item name, short name or numeric ID. Quantity is the number of crafts (defaults to 1).**
<br>Command: `!craft <item-name> <quantity>`
<br>Command: `!craft Assault Rifle 10`
<br>Command: `!craft rocket 100`

![In-Game Command craft Image](images/ingame_commands/craft_ingame.png)


## **death/deaths**

> **Get recent death events of the team or from a specific teammate.**
<br>Command: `!deaths`
<br>Command: `!death Alle`

![In-Game Command death Image](images/ingame_commands/death_ingame.png)


## **decay ingame**

> **Estimate decay time for an item, building block or vehicle. Times use bundled RustLabs data and assume decay is active.**
<br>Usage: `!decay <name or item ID> [current HP]`
<br>Command: `!decay Sheet Metal Door`
<br>Command: `!decay Tug Boat 100`
<br>Command: `!decay armored wall 450`

![In-Game Command decay Image](images/ingame_commands/decay_ingame.png)


## **despawn ingame**

Use `!despawn <item name, short name or ID>` in team chat. With the bot language set to Korean, `!소멸` also works.

For example, `!despawn Workbench Level 2` returns 40 minutes.


## **events**

> **Get recent In-Game events.** Available events are cargo, heli, small, large, chinook
<br>Command: `!events` - Get last 5 events
<br>Command: `!events 3` - Get last 3 events
<br>Command: `!events cargo` - Get last 5 events from cargo
<br>Command: `!events cargo 2` - Get last 2 events from cargo

![In-Game Command events Image](images/ingame_commands/events_ingame.png)


## **heli**

> **Get information about Patrol Helicopter (Location, time since last downed, time since last on map).**
<br>Command: `!heli`

![In-Game Command heli Image](images/ingame_commands/heli_ingame.png)


## **large**

> **Get information about Large Oil Rig (Time till crate unlocks, time since last trigger).**
<br>Command: `!large`

![In-Game Command large Image](images/ingame_commands/large_ingame.png)


## **leader**

> **Give/Take the Team Leadership.** Calling the leader command alone will give the caller leadership. You can also give the leadership to a team member by writing the name or part of the name after the command.
<br>`This command only works if the current leader is the person that setup the bot.`

Subcommand | Description | Required
---------- | ----------- | --------
`<team_member_name>` | The name or part of the name of a team member (`!leader <name>`). | `False`

![In-Game Command leader Image](images/ingame_commands/leader_ingame.png)


## **marker**

> **Set custom markers anywhere on the map.** This command can be very useful for small stash locations. Place down a small stash, create a marker on that spot and be able to navigate back to that exact place at a later stage. To list all registered markers, run `!markers`.

Subcommand | Description | Required
---------- | ----------- | --------
`add` | Add a custom marker (`!marker add <name>`). | `False`
`remove` | Remove a custom marker (`!marker remove <id>`). | `False`
`<marker_name>` | Calling with the name of the marker will let you navigate to that marker (`!marker <name>`). | `False`

![In-Game Command marker Image](images/ingame_commands/marker_ingame.png)


## **market ingame**

Use `!market search sell Thompson`, `!market search buy scrap`, or `!market search all metal.fragments`. Team chat shows up to three matching orders. See [the market command](#market) for data availability and the paired Storage Monitor option.


## **monument**

In Rust team chat, use `!monument` (Korean alias `!기념물`) to find the nearest named monument.
The distance is the straight-line distance on the map from your reported position to its marker, rounded to the nearest metre. The grid is shown when the marker is inside the map grid. Underground tunnel and dungeon system markers are skipped.

## **mute**

> **Mute the bot from the In-Game Team Chat.** This will mute everything the bot would normally say in Team Chat such as command response, event notifications, timers, Smart Device notifications.
<br>Command: `!mute`

![In-Game Command mute Image](images/ingame_commands/mute_ingame.png)


## **note/notes**

> **Create notes about meaningful things.** To list all registered notes run `!notes`, all note ids will be presented as well.

Subcommand | Description | Required
---------- | ----------- | --------
`add` | Add a note (`!note add <text>`). | `False`
`remove` | Remove a note (`!note remove <id>`). | `False`

![In-Game Command notes Image](images/ingame_commands/notes_ingame.png)


## **offline**

> **Get the currently offline players in your team.**
<br>Command: `!offline`

![In-Game Command offline Image](images/ingame_commands/offline_ingame.png)


## **online**

> **Get the currently online players in your team.**
<br>Command: `!online`

![In-Game Command online Image](images/ingame_commands/online_ingame.png)


## **player/players**

Use `!player <part of a name>` to find an online player or `!players` to list names. Both use the linked BattleMetrics public roster when available and otherwise show online Rust+ teammates. A `+N` suffix counts matches omitted to fit team chat.

## **pop**

> **Get the current population of the server including queue size and max population.**
<br>Command: `!pop`

![In-Game Command pop Image](images/ingame_commands/pop_ingame.png)


## **prox**

> **Get the distance to the three closest teammates.** To get the three closest teammates run `!prox`. To get the distance to a team member run `!prox <name or part of name>`.

![In-Game Command prox Image](images/ingame_commands/prox_ingame.png)


## **recycle ingame**

Use `!recycle <item> [quantity] [recycler-type]` in team chat for the expected final materials. For example, `!recycle Workbench Level 2` looks up one workbench and `!recycle Workbench Level 2 3 safe-zone-recycler` looks up three. With the bot language set to Korean, `!재활용` also works.

![In-Game Command recycle Image](images/ingame_commands/recycle_ingame.png)


## **research ingame**

Use `!research <item name, short name or ID>` in team chat. For example, `!research Fire Arrow` shows the same scrap costs as `/research name:arrow.fire`. With the bot language set to Korean, `!연구` also works.

![In-Game Command research Image](images/ingame_commands/research_ingame.png)


## **send**

> **Send a message to a discord user.**
<br>Command: `!send Alle Hello my friend!`

![In-Game Command send Image](images/ingame_commands/send_ingame.png)


## **small**

> **Get information about Small Oil Rig (Time till crate unlocks, time since last trigger).**
<br>Command: `!small`

![In-Game Command small Image](images/ingame_commands/small_ingame.png)


## **stack ingame**

Use `!stack <item name, short name or ID>` in team chat. For example, `!stack metal.fragments` returns 1000. With the bot language set to Korean, `!스택` also works.


## **steamid**

Use `!steamid` in team chat to see your own Steam ID. Use `!steamid <name>` to look up a current teammate, including an offline one. An exact name takes priority over a partial match. If several names match, use the full name.

Subcommand | Description | Required
---------- | ----------- | --------
`<team_member_name>` | The name or part of the name of a team member (`!steamid <name>`). | `False`

![In-Game Command steamid Image](images/ingame_commands/steamid_ingame.png)


## **team**

> **Get the names of all members in the team.**
<br>Command: `!team`

![In-Game Command team Image](images/ingame_commands/team_ingame.png)


## **time**

> **Get the current time In-Game and time till day/night.**
<br>Command: `!time`

![In-Game Command time Image](images/ingame_commands/time_ingame.png)


## **timer**

> **Set custom timers that will notify whenever the timer have expired.** To list all registered timers run `!timers`.
<br>`The argument <time> is used to set time in the format: 2h15m or 15m10s etc... (not space between d/h/m/s).`

Subcommand | Description | Required
---------- | ----------- | --------
`add` | Add a custom timer (`!timer add <time> <text>`). | `False`
`remove` | Remove a custom timer (`!timer remove <id>`). | `False`

![In-Game Command timer Image](images/ingame_commands/timer_ingame.png)


## **tr**

> **Translate a text from English to another language.**
<br>Command: `!tr <language-code> <Text>`

Subcommand | Description | Required
---------- | ----------- | --------
`language` | Get the language code (`!tr language <language>`). | `False`
`<language-code>` | Translate the text to this language (`!tr <language> <text>`). | `False`

For example, `!tr language Western Frisian` gives `fy`. Language names are looked up locally in English.
`!tr ko On my way` sends the text to Google Translate. In a Korean guild, you can also use `!번역` and `!번역 언어 Korean`.

![In-Game Command get language code Image](images/ingame_commands/language_code_ingame.png)
![In-Game Command translateTo Image](images/ingame_commands/translateTo_ingame.png)


## **trf**

> **Translate a text from a language to another language.**
<br>Command: `!trf <language-code-from> <language-code-to> <Text>`

For example, `!trf ko en 기지로 복귀 중` translates Korean to English. The Korean alias is `!지정번역`.

![In-Game Command translateFrom Image](images/ingame_commands/translateFrom_ingame.png)

## **tts**

> **Send a Text-To-Speech message to the Discord teamchat channel.** To execute a Text-To-Speech command run `!tts <text>`.
<br>Command: `!tts <text>`

For example, `!tts Back at base` posts the sender’s name and message to the configured Discord team chat channel.
You can also use it in the bot’s Discord commands channel. In a Korean guild, `!읽어줘 기지에 도착했어` works too.
The bot needs **Send TTS Messages** in the destination channel. Playback depends on each listener’s [Discord TTS notification settings](https://support.discord.com/hc/en-us/articles/212517297-Text-to-Speech-101).

![In-Game Command tts Image](images/ingame_commands/tts_ingame.png)


## **unmute**

> **Unmute the bot from the In-Game Team Chat.**
<br>Command: `!unmute`

![In-Game Command unmute Image](images/ingame_commands/unmute_ingame.png)


## **upkeep ingame**

Use `!upkeep` in team chat to list the name, entity ID and remaining protection time of each known tool cupboard monitor on the current Rust server. In Korean, `!유지시간` also works. The bot uses the latest monitored expiry time and reports when protection has expired or a monitor cannot be read.

![In-Game Command upkeep Image](images/ingame_commands/upkeep_ingame.png)


## **uptime ingame**

Shows the time since Discord first marked the bot ready and the duration of this Rust+ connection. Reconnecting to Rust restarts only the connection duration.
<br>Command: `!uptime`

![In-Game Command uptime Image](images/ingame_commands/uptime_ingame.png)


## **vendor**

> **Get information about the Traveling Vendor (Current Location, Time since last Traveling Vendor).**
<br>Command: `!vendor`

![In-Game Command vendor Image](images/ingame_commands/vendor_ingame.png)


## **wipe**

> **Get the time since it was wiped.**
<br>Command: `!wipe`

![In-Game Command wipe Image](images/ingame_commands/wipe_ingame.png)