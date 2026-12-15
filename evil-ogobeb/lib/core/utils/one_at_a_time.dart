/// Runs async jobs one after another, in the order they were asked for. A job that fails does not stop the ones behind it.
///
/// Why it exists: a live room changes its role (listener / speaker) by leaving and joining again. Two such changes running at once could leave the phone in the
/// wrong one, which sounded like "the voice stopped when I changed seat".
class OneAtATime {
  Future<void> _last = Future<void>.value();

  Future<T> run<T>(Future<T> Function() job) {
    final result = _last.then((_) => job());
    _last = result.then<void>((_) {}, onError: (Object _) {});
    return result;
  }
}
