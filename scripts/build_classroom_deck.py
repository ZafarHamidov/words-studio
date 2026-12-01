"""Publish the classroom's word-list and example fields, preserving card order."""
import argparse
import json
from pathlib import Path


def build_classroom_deck(source: Path, output: Path):
    words = json.loads(source.read_text(encoding='utf-8'))
    if len(words) != 570 or len({word['word'] for word in words}) != 570:
        raise ValueError('The classroom needs exactly 570 unique words in their original order')
    result = []
    for word in words:
        dictionary = word.get('definition_data') or {}
        meanings = []
        for meaning in dictionary.get('meanings', []):
            definitions = [
                {'definition': definition['definition'], 'example': definition['example']}
                for definition in meaning.get('definitions', [])
                if definition.get('definition') and str(definition.get('example') or '').strip()
            ]
            if definitions:
                meanings.append({'partOfSpeech': meaning.get('partOfSpeech', ''), 'definitions': definitions})
        if not meanings:
            raise ValueError(f'No paired dictionary example for {word["word"]}')
        entry = {key: word.get(key, '') for key in ('word', 'pos', 'hint', 'phonetic', 'dictionary_url')}
        entry['definition_data'] = {key: dictionary[key] for key in ('source', 'source_url', 'source_urls', 'licenses') if key in dictionary}
        entry['definition_data']['meanings'] = meanings
        result.append(entry)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'Classroom deck: {len(result)} words, {output.stat().st_size:,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    build_classroom_deck(args.source, args.output)
