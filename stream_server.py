import asyncio
import json
import threading

import websockets
import yfinance as yf

# Tickers you stream from yfinance. You can expand this as needed.
TICKERS = ["AAPL", "MSFT", "TSLA", "BTC-USD"]

# Connected browser clients
CLIENTS = set()
# Queue for messages coming from yfinance
MESSAGE_QUEUE = asyncio.Queue()


def normalize_message(message: dict) -> dict:
    """
    Convert yfinance websocket message into a simple, UI-friendly format.

    NOTE: You should print `message` once to see its exact structure and
    adjust these keys accordingly.
    """
    # Guessing common field names – adjust to your real payload:
    symbol = (
        message.get("id")
        or message.get("symbol")
        or message.get("ticker")
        or message.get("s")
    )
    price = (
        message.get("price")
        or message.get("p")
        or message.get("lastPrice")
    )
    ts = (
        message.get("time")
        or message.get("timestamp")
        or message.get("t")
    )

    return {
        "symbol": symbol,
        "price": price,
        "ts": ts,
        "raw": message,  # keep raw in case you need more fields client-side
    }


def yfinance_message_handler(message):
    """
    This is called by yfinance's WebSocket thread.
    We push the normalized message into the asyncio queue.
    """
    loop = asyncio.get_event_loop()
    normalized = normalize_message(message)
    # Hand it over to the async world
    loop.call_soon_threadsafe(MESSAGE_QUEUE.put_nowait, normalized)


def run_yfinance():
    """
    Runs in a background thread. Listens to yfinance and calls the handler
    for each message.
    """
    print("Starting yfinance WebSocket...")
    ws = yf.WebSocket()
    ws.subscribe(TICKERS)
    ws.listen(yfinance_message_handler)


async def broadcast_loop():
    """
    Async task: reads from MESSAGE_QUEUE and sends to all connected clients.
    """
    while True:
        msg = await MESSAGE_QUEUE.get()
        if not CLIENTS:
            continue

        text = json.dumps(msg)
        dead_clients = []

        for client in list(CLIENTS):
            try:
                await client.send(text)
            except Exception:
                dead_clients.append(client)

        # Cleanup disconnected clients
        for c in dead_clients:
            CLIENTS.discard(c)


async def ws_handler(websocket):
    """
    Handles each browser connection.
    """
    print("Client connected")
    CLIENTS.add(websocket)
    try:
        async for _ in websocket:
            # You can handle incoming messages here if needed
            pass
    finally:
        print("Client disconnected")
        CLIENTS.discard(websocket)


async def main():
    # Start WebSocket server for browsers
    server = await websockets.serve(ws_handler, "0.0.0.0", 8765)
    print("Browser WebSocket server listening on ws://0.0.0.0:8765")

    # Start broadcast loop
    asyncio.create_task(broadcast_loop())

    # Start yfinance in background thread
    t = threading.Thread(target=run_yfinance, daemon=True)
    t.start()

    # Keep the event loop running
    await asyncio.Future()  # run forever


if __name__ == "__main__":
    asyncio.run(main())
