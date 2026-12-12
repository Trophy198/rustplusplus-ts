# Discord Text Channels Documentation

## Discord Text Channels

* [**Information**](discord_text_channels.md#information-channel)
* [**Servers**](discord_text_channels.md#servers-channel)
* [**Settings**](discord_text_channels.md#settings-channel)
* [**Commands**](discord_text_channels.md#commands-channel)
* [**Events**](discord_text_channels.md#events-channel)
* [**Teamchat**](discord_text_channels.md#teamchat-channel)
* [**Switches**](discord_text_channels.md#switches-channel)
* [**Switchgroups**](discord_text_channels.md#switch-groups-channel)
* [**Alarms**](discord_text_channels.md#alarms-channel)
* [**Storagemonitors**](discord_text_channels.md#storagemonitors-channel)
* [**Activity**](discord_text_channels.md#activity-channel)
* [**Trackers**](discord_text_channels.md#trackers-channel)


## Information Channel

> The Information Channel present information about the currently connected Rust Server. It is split up into four sections, `The Map`, `Server Information`, `Event Information` and `Team Member Information` (See below).

**The Map** is simple an image of the Rust Server Map.
<br>

**Server Information** is just that, information about the server such as:
- Players currently online
- Time In-Game
- How long ago Map Wipe was
- Time till day/night
- Map Size
- Map Seed
- Map Salt
- Map Name
- Connect information for join through In-Game console
<br>

**Event Information** shows event activities In-Game such as:
- Cargoship
- Patrol Helicopter
- Small Oil Rig
- Large Oil Rig
- Chinookk 47
<br>

**Team Member Information** shows the entire team. Whos online/offline/afk/alive/dead, location, leader and paired.

![Discord Text Channel Information](images/channels/information_channel.png)

**Battlemetrics Online Players** shows all online players on the server.


## Servers Channel

> The Server Channel lists all the paired Rust Servers. Given that you have setup your Credentials properly, once you pair a Rust Server In-Game via `ESC -> Rust+ -> Pair With Server`, it should automatically appear in the `servers` channel. From there you can decide which server you want the bot to connect to by clicking the `CONNECT` button for that server.

The server embed displays a bunch of information. The title of the embed is the name of the server. The Battlemetrics Id is also displayed as well as if the server is streamer mode or not. The Description of the embed is basically the description of the Rust Server. Here you can also find the connect information that could be found in `information` channel. You can also see who is the hoster of the bot for the server.
<br>

There are a few buttons for each server. The `CONNECT` button lets you start a connection to the server. Once connected you can disconnect by clicking the `DISCONNECT` button. By clicking the `WEBSITE` button, you will be re-directed to the Rust Servers website. By clicking the `BATTLEMETRICS` button, you will be re-directed to the Battlemetrics page for the Rust Server. By clicking the `EDIT` button, you can change the `Battlemetrics Id` for the server. By clicking the `CUSTOM TIMERS` button, you can change Custom Timers for Cargoship egress time and time before a Locked Crate at Oil Rig is unlocked. Use `CREATE TRACKER` to add a Rust+ team or BattleMetrics player tracker to the `trackers` channel. By clicking the `CREATE SWITCH GROUP` button, you create a Smart Switch Group that can be used to manage several Smart Switches at once. The Smart Switch Group will appear in the `switchgroups` Text-Channel on Discord. To remove the Server, just click the trashcan button.

![Discord Text Channel Servers](images/channels/servers_channel.png)


## Settings Channel

> The Settings Channel contain a bunch of different settings for rustplusplus. There are settings for language, voice gender, command prefix, trademark visibility, allow in-game commands, mute in-game, in-game teammate notifications, command delay, Smart Alarm notifications, enable leader command, battlemetrics notifications, wipe detection, vending machine subscription and event notifications.

![Discord Text Channel Settings](images/channels/settings_channel.png)


## Commands Channel

> The Commands Channel allows you to run In-Game Commands straight from Discord.

![Discord Text Channel Commands](images/channels/commands_channel.png)


## Events Channel

> The Events Channel contains all the event notifications that occurs such as:

- `Cargoship spawn`
- `Cargoship despawn`
- `Cargoship enters egress stage`
- `Patrol Helicopter spawn`
- `Patrol Helicopter despawn`
- `Patrol Helicopter destroyed`
- `Locked Crate at Oil Rig Unlocked`
- `Oil Rig have been triggered`
- `Chinook 47 spawn`
- `New Vending Machine detected`

![Discord Text Channel Events](images/channels/events_channel.png)


## Teamchat Channel

> The Teamchat Channel makes it possible to communicate with your teammates In-Game. What you write in `teamchat` Channel appears In-Game and whatever you write In-Game appears in the `teamchat` Channel.

![Discord Text Channel Teamchat](images/channels/teamchat_channel.png)


## Switches Channel

> The Switches Channel lists all the paired Smart Switches. See [Smart Devices](smart_devices.md#smart-switches).


## Switch Groups Channel

> The Switch Groups Channel lists all groups of Smart Switches. See [Smart Devices](smart_devices.md#smart-switch-groups).


## Alarms Channel

> The Alarms Channel lists all the paired Smart Alarms. See [Smart Devices](smart_devices.md#smart-alarms).


## Storagemonitors Channel

> The Storagemonitors Channel lists all the paired Storage Monitors. See [Smart Devices](smart_devices.md#storage-monitors).

## Activity Channel

> The Activity Channel is used to display a bunch of different things such as team member joined/ left/ connected/ disconnected/ killed/ offline killed, Not found notifications from Smart Devices, Smart Alarm notifications, Decaying notifications, Tracker information, Server went down/up notifications, facepunch news, Battlemetrics notifications etc...

![Discord Text Channel Activity](images/channels/activity_channel.png)


## Trackers Channel

In the servers channel, an administrator can select **Create tracker**, enter a name, and leave the player IDs blank. The new card shows the paired Rust server’s current teammates and their online or offline status. Rust+ team mode works without a BattleMetrics account or token.

For players outside your team, link the server with `/players link`, configure `RPP_BATTLEMETRICS_TOKEN`, and enter BattleMetrics player IDs when creating the tracker. A match in the server’s public roster confirms that a player is online. A missing entry or unavailable roster is shown as **Status unknown**.

The activity channel shows one Rust+ connection or disconnection message per teammate change, with the names of matching trackers. For tracked BattleMetrics IDs, the bot reports appearances and disappearances between successful public roster checks. The first automatic check after startup, relinking, or an unavailable roster establishes a baseline. A player who disappears can still be online.

Select **History** on a tracker card to see observed online time, the last online observation and changes in status or name for each player ID. Times are in UTC and show when the bot observed a change. Online time includes the interval between consecutive online observations up to 90 seconds apart. Gaps in coverage and restarts start a new interval. Refreshing the card manually adds no time. The bot keeps the latest 100 changes per player and up to 100 former players in addition to current watches. The reply is visible only to you. Long histories are attached as a text file.

Administrators can enable **@everyone** or **Team chat** on each tracker card. Both start off. Overlapping watches on the same server share one notification for the same change. Team chat delivery uses that Rust server’s connection and respects the bot mute setting.

The bot checks saved trackers 60 seconds after the previous check finishes. Cards update when their displayed data changes. The timestamp shows the last card update. Select **Refresh** to update a card immediately. If someone deletes the Discord message, the bot restores it at the next change or during its 15-minute message check. An administrator can delete a tracker with the trash button. Bot startup and `/reset channel channel:trackers` restore saved trackers. To test cards and notifications locally, run `npm run build` followed by `node --test tests/tracker-channel.test.cjs tests/tracker-team-alerts.test.cjs`. The tests use a local Rust+ server and mock BattleMetrics responses.
