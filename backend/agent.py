import json
import os
import time

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentSession,
    AutoSubscribe,
    JobContext,
    WorkerOptions,
    cli,
)
from livekit.plugins import google
from livekit.plugins.spatialreal import AvatarSession

load_dotenv()


class VoiceAssistant(Agent):
    def __init__(self) -> None:
        super().__init__(
            instructions="You are a helpful voice assistant. Keep replies short and natural."
        )


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    session = AgentSession(
        llm=google.realtime.RealtimeModel(
            model=os.getenv("E2E_GOOGLE_MODEL", "gemini-2.5-flash"),
            voice=os.getenv("E2E_GOOGLE_VOICE", "Puck"),
            api_key=os.getenv("GOOGLE_API_KEY"),
        )
    )

    avatar = AvatarSession()
    await avatar.start(session, room=ctx.room)
    await session.start(agent=VoiceAssistant(), room=ctx.room)

    # --- Debug event hooks ---
    async def _publish_debug(event: str) -> None:
        payload = json.dumps({"event": event, "timestamp": time.time()}).encode()
        await ctx.room.local_participant.publish_data(payload, topic="debug")

    @session.on("user_speech_committed")
    def _on_user_speech(*_args: object) -> None:
        import asyncio
        asyncio.ensure_future(_publish_debug("user_speech_committed"))

    @session.on("agent_speech_committed")
    def _on_agent_speech(*_args: object) -> None:
        import asyncio
        asyncio.ensure_future(_publish_debug("agent_speech_committed"))


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(entrypoint_fnc=entrypoint, agent_name="voice-assistant")
    )
