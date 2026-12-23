"""
anyio runs ordinary functions in threads next to the event loop: every `def` endpoint of FastAPI, for example. With one
thread the loop runs them itself, one after the other. Portals, which starlette's TestClient lives on, are the other way
around: whoever waits for an answer turns the loop until it is there.
"""
import asyncio
import contextlib
from concurrent.futures import Future

from _mirror._patches import without_loop


class _AtOnce:
    """The queue of a worker: what is put in is done by the time `put_nowait` returns."""

    def __init__(self, worker):
        self._worker = worker
        self._items = []

    def put_nowait(self, item):
        if item is None:
            return
        self._items += [item, None]
        with without_loop():
            self._worker.run()

    def get(self):
        return self._items.pop(0)

    def task_done(self):
        pass


def _workers(module):
    def start(self):
        self._started.set()
        self.queue = _AtOnce(self)

    def run_async(cls, func, args, token):
        raise NotImplementedError(
            'anyio.from_thread.run() is not available here: this Python has one thread, and the event loop is waiting for it.')

    module.WorkerThread.start = start
    backend = module.AsyncIOBackend
    backend.run_async_from_thread = classmethod(run_async)
    backend.run_sync_from_thread = classmethod(lambda cls, func, args, token: func(*args))


def _turn(loop, future):
    """Runs the loop until the future is done, from wherever this is called."""
    outer = asyncio.events._get_running_loop()
    asyncio.events._set_running_loop(None)
    try:
        loop.run_until_complete(asyncio.wait([asyncio.wrap_future(future, loop=loop)]))
    finally:
        asyncio.events._set_running_loop(outer)


def _portals(module):
    from _mirror._patches import Loop

    class Answer(Future):
        loop = None

        def result(self, timeout=None):
            if not self.done() and self.loop and not self.loop.is_running():
                _turn(self.loop, self)
            return super().result(timeout)

        def exception(self, timeout=None):
            if not self.done() and self.loop and not self.loop.is_running():
                _turn(self.loop, self)
            return super().exception(timeout)

    class Portal(module.BlockingPortal):
        def __init__(self):
            super().__init__()
            self._loop = asyncio.get_running_loop()
            # Never the number of a thread, so that nobody is told to be in the wrong one.
            self._event_loop_thread_id = -1

        def _spawn_task_from_thread(self, func, args, kwargs, name, future):
            future.loop = self._loop
            status = kwargs.get('task_status')
            if status is not None:
                status._future.loop = self._loop

            def spawn():
                self._task_group.start_soon(lambda: self._call_func(func, args, kwargs, future), name=name)
            self._loop.call_soon(spawn)

    @contextlib.contextmanager
    def start_blocking_portal(backend='asyncio', backend_options=None, *, name=None):
        loop = Loop()
        ready = Answer()

        async def main():
            async with Portal() as portal:
                ready.set_result(portal)
                await portal.sleep_until_stopped()

        task = loop.create_task(main())
        ended = Answer()
        task.add_done_callback(lambda t: ended.set_result(None if t.cancelled() else t.exception()))
        ready.loop = ended.loop = loop
        portal = ready.result()
        cancel = False
        try:
            yield portal
        except BaseException:
            cancel = True
            raise
        finally:
            with contextlib.suppress(RuntimeError):
                portal.call(portal.stop, cancel)
            error = ended.result()
            loop.close()
            if error is not None and not cancel:
                raise error

    module.Future = Answer
    module.start_blocking_portal = start_blocking_portal


def adjust(module):
    (_portals if module.__name__ == 'anyio.from_thread' else _workers)(module)
