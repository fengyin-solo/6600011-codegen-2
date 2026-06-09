from app.services.eeg_processor import generate_mock_eeg, compute_heatmap, SAMPLE_RATE

try:
    data = generate_mock_eeg(10.0)
    result = compute_heatmap(data['data']['Fp1'], SAMPLE_RATE, 0.5)
    print('OK - timeLabels:', len(result['timeLabels']))
    for b in result['bandNames']:
        hl = len(result['heatmap'][b])
        al = len(result['anomalies'][b])
        print(f'  {b}: heatmap={hl} anomalies={al} match={hl==al}')
    print('Full result keys:', list(result.keys()))
    print('Sample anomaly (delta):', result['anomalies']['delta'][:5])
except Exception as e:
    import traceback
    traceback.print_exc()
    print(f'ERROR: {type(e).__name__}: {e}')
