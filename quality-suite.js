(function () {
  function valueAt(object, path) {
    return path.split(".").reduce((current, key) => current?.[key], object);
  }

  function normalize(value) {
    return Array.isArray(value) ? value.join("") : String(value ?? "");
  }

  function expectEqual(failures, label, actual, expected) {
    if (normalize(actual) !== normalize(expected)) {
      failures.push(`${label}: 期望 ${normalize(expected)}，实际 ${normalize(actual)}`);
    }
  }

  function expectedChecks(fixture) {
    const expected = fixture.expected || {};
    return [
      ["parserMode", "schema.source.parserMode"],
      ["heroPosition", "schema.hand.hero.position"],
      ["heroCards", "schema.hand.hero.cards"],
      ["villainPosition", "schema.hand.villain.position"],
      ["villainName", "schema.hand.villain.name"],
      ["board", "schema.hand.board.flop"],
      ["turn", "schema.hand.board.turn"],
      ["river", "schema.hand.board.river"],
      ["potType", "schema.hand.potType"],
      ["focusStreet", "schema.analysisInput.focusStreet"],
      ["focusBet", "schema.analysisInput.focusBet"],
      ["effectiveStack", "schema.hand.effectiveStack"],
      ["heroResult", "schema.hand.result.heroResult"],
      ["heroStateLevel", "schema.hand.hero.state.level"],
    ].filter(([key]) => Object.prototype.hasOwnProperty.call(expected, key));
  }

  function runFixture(fixture) {
    const parser = window.RiverNoteDevTests?.parseHandInput || window.DPHandParser?.parseHandInput;
    if (!parser) {
      return {
        title: fixture.title,
        passed: false,
        failures: ["解析模块未加载"],
      };
    }

    const hand = parser(fixture.input);
    const failures = [];
    expectEqual(failures, "schemaVersion", hand.schema?.schemaVersion, "hand-review-v1");
    if (!hand.report?.title) failures.push("报告未生成");
    if (!hand.schema?.quality) failures.push("quality缺失");
    if (!hand.schema?.source?.rawText) failures.push("source.rawText缺失");
    if (!hand.schema?.hand?.actions?.length) failures.push("标准行动线缺失");

    expectedChecks(fixture).forEach(([key, path]) => {
      expectEqual(failures, key, valueAt(hand, path), fixture.expected[key]);
    });

    return {
      title: fixture.title,
      passed: failures.length === 0,
      failures,
      hand,
    };
  }

  function runAll(fixtures = window.DPHandFixtures || []) {
    const results = fixtures.map(runFixture);
    return {
      total: results.length,
      passed: results.filter((item) => item.passed).length,
      failed: results.filter((item) => !item.passed).length,
      results,
    };
  }

  window.DPQualitySuite = {
    runAll,
    runFixture,
  };
})();
